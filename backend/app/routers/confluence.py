"""Confluence (read-only): recent pages, search, and a page with its ADF body and attachments.

Same site and API token as Jira; paths are under /wiki. Page bodies come as ADF
(atlas_doc_format), which the frontend already renders for Jira descriptions/comments.
"""

import asyncio
import json
import logging
import re
import time
from urllib.parse import unquote

import httpx
from fastapi import APIRouter, HTTPException, Path, Query, Request

from ..config import get_settings
from ..deps import authed_jira_request
from .. import state_store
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


# Pages opened in Taskara. Reading through the API doesn't count as a view in Confluence, so its
# recently-viewed list never sees them; they're remembered here and listed first.
TASKARA_VIEWS = "confluence_views"
MAX_TASKARA_VIEWS = 30
TASKARA_VIEW_DAYS = 30


def _record_view(page: dict) -> None:
    entry = {
        "id": page["id"], "title": page.get("title", ""), "space": page.get("space") or {"key": "", "name": ""},
        "excerpt": "", "lastModified": (page.get("version") or {}).get("createdAt"), "url": page.get("url"),
        "viewedAt": time.time(),
    }
    views = [v for v in state_store.load(TASKARA_VIEWS, []) if isinstance(v, dict) and v.get("id") != page["id"]]
    state_store.save(TASKARA_VIEWS, [entry, *views][:MAX_TASKARA_VIEWS])


def _taskara_views() -> list[dict]:
    cutoff = time.time() - TASKARA_VIEW_DAYS * 86400
    return [{k: v for k, v in e.items() if k != "viewedAt"}
            for e in state_store.load(TASKARA_VIEWS, []) if isinstance(e, dict) and e.get("viewedAt", 0) >= cutoff]


@router.get("/recent")
async def recent_pages(
    request: Request,
    start: int = Query(default=0, ge=0),
    limit: int = Query(default=25, ge=1, le=50),
):
    """Pages the user viewed recently: opened in Taskara first (newest first), then Confluence's own
    recently viewed (newest edits first), without repeats. `nextStart` counts Confluence's list only."""
    cql = f"type = page AND id in recentlyViewedContent({RECENT_LIMIT}) ORDER BY lastmodified DESC"
    remote = await _search(request, cql, start, limit)
    local = _taskara_views()
    seen = {v["id"] for v in local}
    rest = [r for r in remote["results"] if r["id"] not in seen]
    if start:
        return {"results": rest, "nextStart": remote["nextStart"]}
    merged = [*local, *rest][:limit]
    # Confluence results cut off here come back on the next page.
    shown_remote = {r["id"] for r in merged} & {r["id"] for r in rest}
    consumed = next((i for i, r in enumerate(remote["results"]) if r["id"] not in seen and r["id"] not in shown_remote), None)
    next_start = remote["nextStart"] if consumed is None else start + consumed
    return {"results": merged, "nextStart": next_start}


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

    async def ancestors():
        try:
            data = await _call(request, f"/wiki/api/v2/pages/{page_id}/ancestors")
        except HTTPException:
            return []
        return [{"id": str(a.get("id")), "type": a.get("type", "page")} for a in (data or {}).get("results", []) if a.get("id")]

    space_data, atts, author, path = await asyncio.gather(
        space(), attachments(), _author(request, version.get("authorId")), ancestors()
    )

    raw = ((page.get("body") or {}).get("atlas_doc_format") or {}).get("value")
    try:
        adf = json.loads(raw) if raw else None
    except ValueError:
        adf = None
    links = page.get("_links") or {}
    result = {
        "id": str(page.get("id", page_id)),
        "title": page.get("title", ""),
        "space": {"key": space_data.get("key", ""), "name": space_data.get("name", "")},
        # Content tree: the space's home page is its root; ancestors run top-down (home first).
        "spaceId": str(page.get("spaceId") or "") or None,
        "homepageId": str(space_data.get("homepageId") or "") or None,
        "ancestors": path,
        "createdAt": page.get("createdAt"),
        "version": {"number": version.get("number"), "createdAt": version.get("createdAt"), "author": author},
        "url": f"{links['base']}{links['webui']}" if links.get("base") and links.get("webui") else None,
        "adf": adf,
        "attachments": [_format_attachment(page_id, a) for a in atts],
    }
    _record_view(result)
    return result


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


# ── Comments (read-only) ─────────────────────────────────────────────

# One v1 call returns every comment on the page, replies included (depth=all) — v2 needs one call per
# thread for replies. Paged; a page with more comments than this is cut off.
COMMENT_PAGE_SIZE = 100
MAX_COMMENT_PAGES = 5
COMMENT_EXPAND = "body.atlas_doc_format,history,extensions.inlineProperties,extensions.resolution,ancestors"


def _comment_adf(c: dict) -> dict | None:
    raw = ((c.get("body") or {}).get("atlas_doc_format") or {}).get("value")
    try:
        return json.loads(raw) if raw else None
    except ValueError:
        return None


async def _all_comments(request: Request, page_id: str) -> list[dict]:
    out: list[dict] = []
    for _ in range(MAX_COMMENT_PAGES):
        try:
            data = await _call(request, f"/wiki/rest/api/content/{page_id}/child/comment", {
                "depth": "all", "limit": COMMENT_PAGE_SIZE, "start": len(out), "expand": COMMENT_EXPAND,
            })
        except HTTPException:
            break
        batch = (data or {}).get("results", [])
        out += batch
        if not batch or not ((data or {}).get("_links") or {}).get("next"):
            break
    return out


async def _users(request: Request, account_ids: set[str]) -> dict[str, dict]:
    """accountId → {accountId, displayName, avatarUrl} in one Jira call."""
    if not account_ids:
        return {}
    try:
        data = await authed_jira_request(
            request, "GET", "/user/bulk", params={"accountId": sorted(account_ids), "maxResults": 200}
        )
    except httpx.HTTPStatusError:
        return {}
    return {u["accountId"]: _format_user(u) for u in (data or {}).get("values", []) if u.get("accountId")}


@router.get("/pages/{page_id}/comments")
async def get_page_comments(request: Request, page_id: str = PAGE_ID):
    """Footer and inline comments (with their replies), oldest first, read-only: one Confluence
    call for all of them, plus one Jira call for the authors' names and avatars."""
    every = await _all_comments(request, page_id)
    created = lambda c: (c.get("history") or {}).get("createdDate") or ""  # noqa: E731
    author_id = lambda c: ((c.get("history") or {}).get("createdBy") or {}).get("accountId")  # noqa: E731
    authors = await _users(request, {author_id(c) for c in every} - {None})

    # Confluence threads one level deep: a reply's first comment ancestor is its thread.
    roots: list[dict] = []
    replies: dict[str, list[dict]] = {}
    for c in every:
        parent = next((str(a["id"]) for a in c.get("ancestors") or [] if a.get("type") == "comment" and a.get("id")), None)
        if parent:
            replies.setdefault(parent, []).append(c)
        else:
            roots.append(c)

    def fmt(c: dict) -> dict:
        return {"id": str(c.get("id", "")), "author": authors.get(author_id(c)), "created": created(c) or None, "adf": _comment_adf(c)}

    def thread(c: dict, **extra) -> dict:
        kids = sorted(replies.get(str(c.get("id")), []), key=created)
        return {**fmt(c), **extra, "replies": [fmt(r) for r in kids]}

    footer, inline = [], []
    for c in sorted(roots, key=created):
        ext = c.get("extensions") or {}
        if ext.get("location") == "inline":
            props = ext.get("inlineProperties") or {}
            inline.append(thread(
                c,
                selection=(props.get("originalSelection") or "")[:300],
                # Matches the page body's `annotation` mark id, so the UI can link text ↔ comment.
                markerRef=props.get("markerRef") or None,
                resolved=((ext.get("resolution") or {}).get("status") or "open") not in ("open", "reopened"),
            ))
        else:
            footer.append(thread(c))
    return {"footer": footer, "inline": inline}


# ── Content tree (read-only) ─────────────────────────────────────────

TREE_KINDS = {"page": "pages", "folder": "folders"}
TREE_TYPES = {"page", "folder"}


@router.get("/tree/{kind}/{node_id}")
async def get_tree_children(
    request: Request,
    kind: str = Path(pattern=r"^(page|folder)$"),
    node_id: str = Path(pattern=r"^\d+$"),
    cursor: str | None = Query(default=None, max_length=500),
):
    """Direct children (pages and folders, in Confluence's order) of a page or folder."""
    params: dict = {"limit": 100}
    if cursor:
        params["cursor"] = cursor
    data = await _call(request, f"/wiki/api/v2/{TREE_KINDS[kind]}/{node_id}/direct-children", params)
    items = [
        {"id": str(c.get("id")), "type": c.get("type"), "title": c.get("title") or "Untitled"}
        for c in (data or {}).get("results", [])
        if c.get("type") in TREE_TYPES and c.get("id") and c.get("status", "current") == "current"
    ]
    nxt = ((data or {}).get("_links") or {}).get("next") or ""
    m = re.search(r"[?&]cursor=([^&]+)", nxt)
    return {"items": items, "nextCursor": unquote(m.group(1)) if m else None}
