"""Proxy for Jira icons (priorities, issue types): custom avatars need auth, so the browser
can't load them straight from Jira."""

import time
from urllib.parse import urlparse

from fastapi import HTTPException, Request
from fastapi.responses import Response

from .config import get_settings
from .deps import authed_jira_stream

ICON_MAX_BYTES = 256 * 1024
# Icon bytes rarely change; keep them so a new browser or device doesn't refetch each from Jira.
ICON_TTL = 24 * 3600
ICON_CACHE_MAX = 300
_icons: dict[str, tuple[float, str, bytes]] = {}


def _icon_response(mime: str, body: bytes) -> Response:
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


async def proxy_icon(request: Request, icon_url: str) -> Response:
    url = urlparse(icon_url or "")
    # Only ever fetch from our own Jira site.
    if not icon_url or url.netloc != urlparse(get_settings().site_url).netloc:
        raise HTTPException(status_code=404, detail="No icon")
    path = url.path + (f"?{url.query}" if url.query else "")
    hit = _icons.get(path)
    if hit and time.monotonic() - hit[0] < ICON_TTL:
        return _icon_response(hit[1], hit[2])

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

    if len(_icons) >= ICON_CACHE_MAX:
        _icons.pop(min(_icons, key=lambda k: _icons[k][0]))
    _icons[path] = (time.monotonic(), mime, body)
    return _icon_response(mime, body)
