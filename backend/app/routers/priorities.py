"""Priority endpoints."""

import time
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException, Path, Request
from fastapi.responses import Response

from ..config import get_settings
from ..deps import authed_jira_request, authed_jira_stream

router = APIRouter(prefix="/api/priorities", tags=["priorities"])

ICON_MAX_BYTES = 256 * 1024
_LIST_TTL = 600
_list_cache: tuple[float, list[dict]] | None = None


async def _priorities(request: Request) -> list[dict]:
    global _list_cache
    if _list_cache and time.monotonic() - _list_cache[0] < _LIST_TTL:
        return _list_cache[1]
    data = await authed_jira_request(request, "GET", "/priority")
    items = [{"id": str(p["id"]), "name": p["name"], "iconUrl": p.get("iconUrl", "")} for p in (data or [])]
    _list_cache = (time.monotonic(), items)
    return items


@router.get("")
async def list_priorities(request: Request):
    """List all available priorities from Jira."""
    return await _priorities(request)


@router.get("/{priority_id}/icon")
async def priority_icon(request: Request, priority_id: str = Path(pattern=r"^\d+$")):
    """The priority's own Jira icon (custom avatars need auth, so it is proxied)."""
    match = next((p for p in await _priorities(request) if p["id"] == priority_id), None)
    if not match or not match["iconUrl"]:
        raise HTTPException(status_code=404, detail="No icon")
    url = urlparse(match["iconUrl"])
    # Only ever fetch from our own Jira site.
    if url.netloc != urlparse(get_settings().site_url).netloc:
        raise HTTPException(status_code=404, detail="No icon")
    path = url.path + (f"?{url.query}" if url.query else "")

    upstream = await authed_jira_stream(request, path)
    try:
        mime = (upstream.headers.get("content-type") or "").split(";")[0].strip().lower()
        if upstream.status_code >= 400 or not mime.startswith("image/"):
            raise HTTPException(status_code=404, detail="No icon")
        body = b""
        async for chunk in upstream.aiter_bytes():
            body += chunk
            if len(body) > ICON_MAX_BYTES:
                raise HTTPException(status_code=404, detail="No icon")
    finally:
        await upstream.aclose()

    return Response(
        content=body,
        media_type=mime,
        headers={
            "X-Content-Type-Options": "nosniff",
            # SVG opened directly gets no script or origin.
            "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
            "Cache-Control": "private, max-age=86400",
        },
    )
