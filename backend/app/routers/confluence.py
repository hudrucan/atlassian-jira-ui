"""Confluence (read-only): recent pages, search, and a page with its ADF body and attachments.

Same site and API token as Jira; paths are under /wiki. Page bodies come as ADF
(atlas_doc_format), which the frontend already renders for Jira descriptions/comments.
"""

import asyncio
import json
import logging
import re

import httpx
from fastapi import APIRouter, HTTPException, Path, Query, Request

from ..config import get_settings
from ..deps import authed_jira_request
from .attachments import _proxy
from .issues import _format_user, jql_str

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/confluence", tags=["confluence"])

PAGE_ID = Path(pattern=r"^\d+$")
ATTACHMENT_ID = Path(pattern=r"^att\d+$")
RECENT_LIMIT = 50
_HIGHLIGHT = re.compile(r"@@@(?:end)?hl@@@")


async def _call(request: Request, path: str, params: dict | None = None):
    try:
        return await authed_jira_request(request, "GET", path, base="site", params=params)
    except httpx.HTTPStatusError as e:
        status = e.response.status_code
        raise HTTPException(
            status_code=status if status in (400, 401, 403, 404) else 502,
            detail="Confluence request failed",
        ) from e


def _web_url(path: str | None) -> str | None:
    if not path:
        return None
    return f"{get_settings().site_url}/wiki{path}" if path.startswith("/") else path


def _format_result(r: dict) -> dict:
    content = r.get("content") or {}
    space = content.get("space") or {}
    return {
        "id": str(content.get("id", "")),
        "title": content.get("title") or _HIGHLIGHT.sub("", r.get("title", "")),
        "space": {"key": space.get("key", ""), "name": space.get("name", "")},
        "excerpt": " ".join(_HIGHLIGHT.sub("", r.get("excerpt") or "").split())[:240],
        "lastModified": r.get("lastModified"),
        "url": _web_url(r.get("url")),
    }


async def _search(request: Request, cql: str, start: int, limit: int) -> dict:
    data = await _call(
        request,
        "/wiki/rest/api/search",
        {"cql": cql, "start": start, "limit": limit, "expand": "content.space"},
    )
    results = [_format_result(r) for r in (data or {}).get("results", []) if (r.get("content") or {}).get("id")]
    size = (data or {}).get("size", len(results))
    has_next = bool(((data or {}).get("_links") or {}).get("next"))
    return {"results": results, "nextStart": start + size if has_next and size else None}


@router.get("/recent")
async def recent_pages(
    request: Request,
    start: int = Query(default=0, ge=0),
    limit: int = Query(default=25, ge=1, le=50),
):
    """Pages the user viewed recently (newest edits first)."""
    cql = f"type = page AND id in recentlyViewedContent({RECENT_LIMIT}) ORDER BY lastmodified DESC"
    return await _search(request, cql, start, limit)


@router.get("/search")
async def search_pages(
    request: Request,
    q: str = Query(min_length=1, max_length=200),
    start: int = Query(default=0, ge=0),
    limit: int = Query(default=25, ge=1, le=50),
):
    """Pages matching a query, like Confluence's own search box (siteSearch)."""
    cql = f"type = page AND siteSearch ~ {jql_str(q.strip())}"
    return await _search(request, cql, start, limit)


def _format_attachment(page_id: str, a: dict) -> dict:
    att_id = str(a.get("id", ""))
    return {
        "id": att_id,
        "filename": a.get("title", ""),
        "mimeType": a.get("mediaType") or "application/octet-stream",
        "size": a.get("fileSize") or 0,
        "created": a.get("createdAt"),
        "author": None,
        "hasThumbnail": False,
        # ADF media nodes reference the file by this id.
        "mediaId": a.get("fileId"),
        "url": f"/api/confluence/pages/{page_id}/attachments/{att_id}",
    }


async def _author(request: Request, account_id: str | None) -> dict | None:
    if not account_id:
        return None
    try:
        user = await authed_jira_request(request, "GET", "/user", params={"accountId": account_id})
    except httpx.HTTPStatusError:
        return None
    return _format_user(user)


@router.get("/pages/{page_id}")
async def get_page(request: Request, page_id: str = PAGE_ID):
    """A page with its ADF body, space, last editor and attachments."""
    page = await _call(request, f"/wiki/api/v2/pages/{page_id}", {"body-format": "atlas_doc_format"})
    page = page or {}
    version = page.get("version") or {}

    async def space():
        if not page.get("spaceId"):
            return {}
        try:
            return await _call(request, f"/wiki/api/v2/spaces/{page['spaceId']}") or {}
        except HTTPException:
            return {}

    async def attachments():
        try:
            data = await _call(request, f"/wiki/api/v2/pages/{page_id}/attachments", {"limit": 100})
        except HTTPException:
            return []
        return (data or {}).get("results", [])

    space_data, atts, author = await asyncio.gather(space(), attachments(), _author(request, version.get("authorId")))

    raw = ((page.get("body") or {}).get("atlas_doc_format") or {}).get("value")
    try:
        adf = json.loads(raw) if raw else None
    except ValueError:
        adf = None
    links = page.get("_links") or {}
    return {
        "id": str(page.get("id", page_id)),
        "title": page.get("title", ""),
        "space": {"key": space_data.get("key", ""), "name": space_data.get("name", "")},
        "createdAt": page.get("createdAt"),
        "version": {"number": version.get("number"), "createdAt": version.get("createdAt"), "author": author},
        "url": f"{links['base']}{links['webui']}" if links.get("base") and links.get("webui") else None,
        "adf": adf,
        "attachments": [_format_attachment(page_id, a) for a in atts],
    }


@router.get("/pages/{page_id}/attachments/{attachment_id}")
async def get_page_attachment(
    request: Request,
    page_id: str = PAGE_ID,
    attachment_id: str = ATTACHMENT_ID,
    download: bool = Query(default=False),
):
    """Stream a page attachment (inline only for passive types, like Jira attachments)."""
    return await _proxy(
        request,
        f"/wiki/rest/api/content/{page_id}/child/attachment/{attachment_id}/download",
        attachment_id,
        download,
    )
