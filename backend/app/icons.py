"""Proxy for Jira icons (priorities, issue types): custom avatars need auth, so the browser
can't load them straight from Jira."""

from urllib.parse import urlparse

from fastapi import HTTPException, Request
from fastapi.responses import Response

from .config import get_settings
from .deps import authed_jira_stream

ICON_MAX_BYTES = 256 * 1024


async def proxy_icon(request: Request, icon_url: str) -> Response:
    url = urlparse(icon_url or "")
    # Only ever fetch from our own Jira site.
    if not icon_url or url.netloc != urlparse(get_settings().site_url).netloc:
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
