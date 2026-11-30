"""Attachment download / preview proxy.

The browser has no Jira credentials, so attachment bytes are streamed through the
backend. Only a small allow-list of passive types is ever rendered inline; anything
else (HTML, SVG, scripts, office docs, …) is forced to download so an attachment can
never execute script on this app's origin.
"""

import asyncio
import logging
import os
import re
from urllib.parse import quote, unquote
import httpx
from fastapi import APIRouter, File, HTTPException, Path, Query, Request, UploadFile
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask
from ..config import get_settings
from ..deps import authed_jira_stream, resolve_fresh_auth
from ..jira_client import jira_media_id, jira_upload_attachments
from .issues import _format_attachment, limiter

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/attachments", tags=["attachments"])
upload_router = APIRouter(prefix="/api/issues", tags=["attachments"])

MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # per file
MAX_UPLOAD_FILES = 10
ISSUE_KEY = Path(pattern=r"^[A-Za-z][A-Za-z0-9_]*-\d+$")


@upload_router.post("/{key}/attachments")
@limiter.limit(get_settings().rate_limit_mutation)
async def upload_attachments(request: Request, key: str = ISSUE_KEY, files: list[UploadFile] = File(...)):
    """Attach files to an issue (e.g. pasted into a comment).

    Each result carries `mediaId` — the Media Services id needed to embed the file in ADF so
    it renders inline in Jira too — or null if Jira didn't expose it.
    """
    if not files or len(files) > MAX_UPLOAD_FILES:
        raise HTTPException(status_code=422, detail=f"Attach between 1 and {MAX_UPLOAD_FILES} files at a time")

    payload: list[tuple[str, bytes, str]] = []
    for f in files:
        data = await f.read(MAX_UPLOAD_BYTES + 1)
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail=f"{f.filename} is larger than {MAX_UPLOAD_BYTES // (1024 * 1024)} MB")
        name = os.path.basename(f.filename or "") or "attachment"
        payload.append((name, data, f.content_type or "application/octet-stream"))

    auth = await resolve_fresh_auth(request)
    try:
        created = await jira_upload_attachments(key, payload, oauth_token=auth.oauth_token, cloud_id=auth.cloud_id)
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=e.response.status_code, detail=e.response.text)

    async def with_media_id(a: dict) -> dict:
        try:
            media_id = await jira_media_id(str(a.get("id")), oauth_token=auth.oauth_token, cloud_id=auth.cloud_id)
        except httpx.HTTPError:
            media_id = None
        return {**_format_attachment(a), "mediaId": media_id}

    return await asyncio.gather(*(with_media_id(a) for a in created or []))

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
