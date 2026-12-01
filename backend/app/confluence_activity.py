"""Confluence side of the notifications feed (Atlassian's own inbox isn't open to API tokens).

What counts, by others only:
  - mention   a page or comment that @mentions me                         direct
  - reply     a comment replying to one of my comments                    direct
  - comment   a new comment on a page I created (direct) or watch (not)
  - page      someone edited a page I created or watch                    not direct

One CQL search per time window covers all of it: content that mentions me, that I watch or
created, plus comments inside those pages (`container in (…)`; comments aren't "watched"
themselves). The page list and my own comment ids are cached for a few minutes.
"""

import asyncio
import json
import logging
import math
from datetime import datetime, timezone

from . import ttl_cache
from .config import get_settings
from .deps import authed_jira_request

logger = logging.getLogger(__name__)

SEARCH = "/wiki/rest/api/search"
SCOPE_TTL = 600
WINDOW_LIMIT = 50
MAX_CONTAINERS = 150
EXPAND = "content.version,content.container,content.ancestors,content.body.atlas_doc_format"


async def _search(cql: str, limit: int, expand: str = "") -> dict:
    params = {"cql": cql, "limit": limit}
    if expand:
        params["expand"] = expand
    return await authed_jira_request(None, "GET", SEARCH, base="site", params=params) or {}  # type: ignore[arg-type]


async def scope() -> dict:
    """Pages I created or watch, and my recent comments (ids + the pages they sit on)."""
    async def load() -> dict:
        pages, comments = await asyncio.gather(
            _search("type = page AND (watcher = currentUser() OR creator = currentUser()) ORDER BY lastmodified DESC", 100, "content.history"),
            _search('type = comment AND creator = currentUser() AND lastmodified >= now("-90d") ORDER BY lastmodified DESC', 100, "content.container"),
        )
        me = await _me()
        me_pages: set[str] = set()
        all_pages: list[str] = []
        for r in pages.get("results", []):
            c = r.get("content") or {}
            if not c.get("id"):
                continue
            all_pages.append(str(c["id"]))
            if ((c.get("history") or {}).get("createdBy") or {}).get("accountId") == me:
                me_pages.add(str(c["id"]))
        my_comments: set[str] = set()
        for r in comments.get("results", []):
            c = r.get("content") or {}
            if c.get("id"):
                my_comments.add(str(c["id"]))
            container = (c.get("container") or {}).get("id")
            if container and str(container) not in all_pages:
                all_pages.append(str(container))
        return {"mine": me_pages, "containers": all_pages[:MAX_CONTAINERS], "myComments": my_comments}
    return await ttl_cache.cached("confluence-scope", SCOPE_TTL, load)


async def _me() -> str:
    from .routers import notifications  # late import: notifications imports this module
    return await notifications._account_id(None)  # type: ignore[arg-type]


def _scope_clause(containers: list[str]) -> str:
    inside = f" OR container in ({','.join(containers)})" if containers else ""
    return f"(mention = currentUser() OR watcher = currentUser() OR creator = currentUser(){inside})"


def _parse_when(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _actor(user: dict | None) -> dict:
    user = user or {}
    path = (user.get("profilePicture") or {}).get("path") or ""
    if path.startswith("/"):
        path = get_settings().site_url + path
    return {"accountId": user.get("accountId"), "displayName": user.get("displayName", ""), "avatarUrl": path}


def _adf(content: dict) -> dict | None:
    raw = ((content.get("body") or {}).get("atlas_doc_format") or {}).get("value")
    if not raw:
        return None
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return None


def _event(result: dict, me: str, sc: dict, mention_pages: set[str]) -> dict | None:
    from .routers.notifications import _excerpt, _mentions  # shared ADF helpers

    c = result.get("content") or {}
    version = c.get("version") or {}
    author = version.get("by") or {}
    when = _parse_when(version.get("when"))
    if not c.get("id") or not when or author.get("accountId") == me:
        return None
    base = {"source": "confluence", "timestamp": when.isoformat(), "actor": _actor(author)}

    if c.get("type") == "comment":
        container = c.get("container") or {}
        page_id = str(container.get("id") or "")
        adf = _adf(c)
        parents = {str(a.get("id")) for a in c.get("ancestors") or [] if a.get("type") == "comment"}
        on_mine = page_id in sc["mine"]
        if _mentions(adf, me):
            kind = "mention"
        elif parents & sc["myComments"]:
            kind = "reply"
        else:
            kind = "comment"
        return {
            **base,
            "id": f"cf:c:{c['id']}",
            "type": kind,
            "page": {"id": page_id, "title": container.get("title", "")},
            "commentId": str(c["id"]),
            "excerpt": _excerpt(adf),
            "direct": kind in ("mention", "reply") or on_mine,
        }

    page = {"id": str(c["id"]), "title": c.get("title", "")}
    if str(c["id"]) in mention_pages:
        # One event per page: once read, later edits don't bring the same mention back.
        return {**base, "id": f"cf:m:{c['id']}", "type": "mention", "page": page, "direct": True}
    return {
        **base,
        "id": f"cf:p:{c['id']}:{version.get('number', 0)}",
        "type": "page",
        "page": page,
        "excerpt": (version.get("message") or "").strip(),
        "direct": False,
    }


async def window_events(me: str, start: datetime, end: datetime) -> tuple[datetime, list[dict]]:
    """Confluence events by others with start <= time < end, newest first.

    Never raises: if Confluence can't be read, the feed carries on with Jira only.
    """
    try:
        sc = await scope()
        minutes = math.ceil((datetime.now(timezone.utc) - start).total_seconds() / 60) + 1
        since = f'lastmodified >= now("-{minutes}m")'
        found, mentioned = await asyncio.gather(
            _search(f"type in (page, blogpost, comment) AND {_scope_clause(sc['containers'])} AND {since} ORDER BY lastmodified DESC", WINDOW_LIMIT, EXPAND),
            _search(f"type in (page, blogpost) AND mention = currentUser() AND {since}", WINDOW_LIMIT),
        )
    except Exception as e:  # no Confluence on the site, CQL change, network…
        logger.warning("Confluence activity unavailable: %s", e)
        return start, []

    results = found.get("results", [])
    # Capped: anything older than the last result may be missing, so the window starts there.
    if len(results) >= WINDOW_LIMIT and (found.get("totalSize") or 0) > len(results):
        last = _parse_when(((results[-1].get("content") or {}).get("version") or {}).get("when"))
        if last and last > start:
            start = last
    mention_pages = {str((r.get("content") or {}).get("id")) for r in mentioned.get("results", [])}

    events = []
    for r in results:
        e = _event(r, me, sc, mention_pages)
        if not e:
            continue
        when = _parse_when(e["timestamp"])
        if when and start <= when < end:
            e["epochMs"] = int(when.timestamp() * 1000)
            events.append(e)
    return start, events


async def newest_update() -> str | None:
    """Last-modified time of the newest content in scope (the watcher's cheap check)."""
    sc = await scope()
    data = await _search(
        f'type in (page, blogpost, comment) AND {_scope_clause(sc["containers"])} AND lastmodified >= now("-1d") ORDER BY lastmodified DESC',
        1, "content.version",
    )
    results = data.get("results", [])
    if not results:
        return None
    version = (results[0].get("content") or {}).get("version") or {}
    return f"{version.get('when')}#{(results[0].get('content') or {}).get('id')}"


def invalidate_scope() -> None:
    ttl_cache.invalidate("confluence-scope")

