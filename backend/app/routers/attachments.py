"""Attachment download / preview proxy.

The browser has no Jira credentials, so attachment bytes are streamed through the
backend. Only a small allow-list of passive types is ever rendered inline; anything
else (HTML, SVG, scripts, office docs, …) is forced to download so an attachment can
never execute script on this app's origin.
"""

import logging
import re
from urllib.parse import quote, unquote
from fastapi import APIRouter, HTTPException, Path, Query, Request
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask
from ..deps import authed_jira_stream

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/attachments", tags=["attachments"])

ATTACHMENT_ID = Path(pattern=r"^\d+$")

INLINE_SAFE_TYPES = {
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/bmp",
    "application/pdf",
    "text/plain",
}

_FILENAME_STAR = re.compile(r"filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)")
_FILENAME = re.compile(r'filename\s*=\s*"?([^";]+)"?')


def _upstream_filename(content_disposition: str | None) -> str | None:
    if not content_disposition:
        return None
    m = _FILENAME_STAR.search(content_disposition)
    if m:
        return unquote(m.group(1).strip())
    m = _FILENAME.search(content_disposition)
    return m.group(1).strip() if m else None


def _content_disposition(kind: str, filename: str) -> str:
    ascii_name = filename.encode("ascii", "ignore").decode() or "attachment"
    ascii_name = ascii_name.replace('"', "").replace("\\", "")
    return f"{kind}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename)}"


async def _proxy(
    request: Request, path: str, fallback_name: str, download: bool
) -> StreamingResponse:
    upstream = await authed_jira_stream(request, path)
    if upstream.status_code >= 400:
        await upstream.aclose()
        logger.warning("Attachment fetch failed %s: %s", path, upstream.status_code)
        status = (
            upstream.status_code if upstream.status_code in (401, 403, 404) else 502
        )
        raise HTTPException(status_code=status, detail="Attachment not available")

    mime = (
        (upstream.headers.get("content-type") or "application/octet-stream")
        .split(";")[0]
        .strip()
        .lower()
    )
    filename = (
        _upstream_filename(upstream.headers.get("content-disposition")) or fallback_name
    )
    inline = not download and mime in INLINE_SAFE_TYPES

    headers = {
        "Content-Disposition": _content_disposition(
            "inline" if inline else "attachment", filename
        ),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
    }
    if mime != "application/pdf":
        # Belt and braces: even if a browser decides to render it, it gets no script/origin.
        # (Chrome's PDF viewer refuses to run inside a sandboxed document, so PDFs are exempt.)
        headers["Content-Security-Policy"] = (
            "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'"
        )

    return StreamingResponse(
        upstream.aiter_bytes(),
        media_type=mime if inline else "application/octet-stream",
        headers=headers,
        background=BackgroundTask(upstream.aclose),
    )


@router.get("/{attachment_id}/content")
async def get_attachment_content(
    request: Request,
    attachment_id: str = ATTACHMENT_ID,
    download: bool = Query(default=False),
):
    """Stream an attachment (inline for safe image/PDF/text types, otherwise as a download)."""
    return await _proxy(
        request,
        f"/attachment/content/{attachment_id}",
        f"attachment-{attachment_id}",
        download,
    )


@router.get("/{attachment_id}/thumbnail")
async def get_attachment_thumbnail(
    request: Request, attachment_id: str = ATTACHMENT_ID
):
    """Stream the Jira-generated thumbnail for an attachment."""
    return await _proxy(
        request,
        f"/attachment/thumbnail/{attachment_id}",
        f"thumbnail-{attachment_id}.png",
        False,
    )
