"""Notifications feed built from Jira activity.

Atlassian's notification inbox (the bell) isn't reachable with an API token, so the feed is
derived from issues that involve the current user (assignee, reporter or watcher) and were
updated recently: their comments and changelog become events, minus the user's own actions.
Read/unread state lives in the browser.

"direct" marks what is about the user specifically: @mentions, replies to their comments,
assignments to them, and comments/new issues on issues assigned to them.
"""

import asyncio
import logging
import time
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, HTTPException, Query, Request

from ..deps import authed_jira_request
from .issues import _format_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/notifications", tags=["notifications"])

INVOLVING_ME = "(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser())"
MAX_EVENTS = 200
# A first-page request reuses a feed this fresh; later pages accept an older one (same snapshot).
FRESH_SECONDS = 30
CACHE_SECONDS = 600
EXCERPT_CHARS = 180
# Changelog fields that are bookkeeping, not something a person wants to be told about.
NOISY_FIELDS = {
    "rank", "workratio", "worklogid", "timespent", "timeestimate", "timeoriginalestimate",
    "remoteworkitemlink", "remoteissuelink", "development", "lastviewed",
}


def _parse_ts(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        # Jira: 2026-11-30T10:15:00.000+0700
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%S.%f%z")
    except ValueError:
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            return None


def _adf_text(node: dict | list | None) -> str:
    """Flatten ADF to plain text (mentions as @Name), for excerpts."""
    if isinstance(node, list):
        return "".join(_adf_text(n) for n in node)
    if not isinstance(node, dict):
        return ""
    t = node.get("type")
    if t == "text":
        return node.get("text", "")
    if t == "mention":
        text = (node.get("attrs") or {}).get("text") or ""
        return text if text.startswith("@") else f"@{text}"
    if t in ("hardBreak",):
        return " "
    inner = _adf_text(node.get("content"))
    return inner + (" " if t in ("paragraph", "heading", "listItem", "blockquote", "codeBlock") else "")


def _mentions(node: dict | list | None, account_id: str) -> bool:
    if isinstance(node, list):
        return any(_mentions(n, account_id) for n in node)
    if not isinstance(node, dict):
        return False
    if node.get("type") == "mention" and (node.get("attrs") or {}).get("id") == account_id:
        return True
    return _mentions(node.get("content"), account_id)


def _excerpt(adf: dict | None) -> str:
    text = " ".join(_adf_text(adf).split())
    return text if len(text) <= EXCERPT_CHARS else text[: EXCERPT_CHARS - 1].rstrip() + "…"


def _issue_ref(issue: dict) -> dict:
    f = issue.get("fields") or {}
    status = f.get("status") or {}
    return {
        "key": issue["key"],
        "summary": f.get("summary", ""),
        "type": (f.get("issuetype") or {}).get("name", ""),
        "status": status.get("name", ""),
        "statusCategory": (status.get("statusCategory") or {}).get("key", ""),
    }


def _comment_events(issue: dict, comments: list[dict], me: str, cutoff: datetime, assigned_to_me: bool) -> list[dict]:
    by_id = {str(c.get("id")): c for c in comments}
    events = []
    for c in comments:
        author = c.get("author") or {}
        created = _parse_ts(c.get("created"))
        if not created or created < cutoff or author.get("accountId") == me:
            continue
        body = c.get("body")
        parent = by_id.get(str(c.get("parentId"))) if c.get("parentId") else None
        if _mentions(body, me):
            kind = "mention"
        elif parent and (parent.get("author") or {}).get("accountId") == me:
            kind = "reply"
        else:
            kind = "comment"
        events.append({
            "id": f"c:{issue['id']}:{c.get('id')}",
            "type": kind,
            "timestamp": c.get("created"),
            "actor": _format_user(author),
            "issue": _issue_ref(issue),
            "commentId": str(c.get("id")),
            "excerpt": _excerpt(body),
            "direct": kind in ("mention", "reply") or assigned_to_me,
        })
    return events


def _history_event(issue: dict, history: dict, me: str) -> dict | None:
    items = [i for i in history.get("items") or [] if (i.get("field") or "").lower() not in NOISY_FIELDS]
    # Resolution just shadows a status change.
    if any((i.get("field") or "").lower() == "status" for i in items):
        items = [i for i in items if (i.get("field") or "").lower() != "resolution"]
    if not items:
        return None
    kind, changes = "update", []
    for item in items:
        field = item.get("field") or ""
        lower = field.lower()
        if lower == "assignee" and item.get("to") == me:
            kind = "assigned"
        elif lower == "status" and kind != "assigned":
            kind = "status"
        elif lower == "attachment" and item.get("toString") and kind == "update":
            kind = "attachment"
        changes.append({
            "field": "Attachment" if lower == "attachment" else field[:1].upper() + field[1:],
            "from": item.get("fromString"),
            "to": item.get("toString"),
        })
    return {
        "id": f"h:{issue['id']}:{history.get('id')}",
        "type": kind,
        "timestamp": history.get("created"),
        "actor": _format_user(history.get("author")),
        "issue": _issue_ref(issue),
        "changes": changes,
        "direct": kind == "assigned",
    }


async def _latest_comments(request: Request, key: str) -> list[dict]:
    """Search returns the first ~20 comments; busy issues need the newest ones explicitly."""
    try:
        data = await authed_jira_request(
            request, "GET", f"/issue/{key}/comment", params={"orderBy": "-created", "maxResults": 50}
        )
    except httpx.HTTPStatusError:
        return []
    return (data or {}).get("comments", [])


async def _build_feed(request: Request, days: int, max_issues: int) -> tuple[str, list[dict]]:
    """All events in the window, newest first (expensive: one search + a few comment fetches)."""
    try:
        me_data = await authed_jira_request(request, "GET", "/myself")
        search = await authed_jira_request(
            request,
            "GET",
            "/search/jql",
            params={
                "jql": f"{INVOLVING_ME} AND updated >= -{days}d ORDER BY updated DESC",
                "maxResults": max_issues,
                "fields": "summary,status,issuetype,assignee,reporter,creator,created,comment",
                "expand": "changelog",
            },
        )
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=e.response.status_code, detail="Jira request failed") from e

    me = (me_data or {}).get("accountId", "")
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    issues = (search or {}).get("issues", [])

    # Fetch the newest comments for issues whose search payload was truncated.
    truncated = [
        i for i in issues
        if ((i.get("fields") or {}).get("comment") or {}).get("total", 0)
        > len(((i.get("fields") or {}).get("comment") or {}).get("comments", []))
    ]
    extra = await asyncio.gather(*(_latest_comments(request, i["key"]) for i in truncated))
    extra_by_key = {i["key"]: comments for i, comments in zip(truncated, extra)}

    events: list[dict] = []
    for issue in issues:
        f = issue.get("fields") or {}
        assigned_to_me = (f.get("assignee") or {}).get("accountId") == me
        comments = list((f.get("comment") or {}).get("comments", []))
        if issue["key"] in extra_by_key:
            seen = {str(c.get("id")) for c in comments}
            comments += [c for c in extra_by_key[issue["key"]] if str(c.get("id")) not in seen]
        events += _comment_events(issue, comments, me, cutoff, assigned_to_me)

        for history in (issue.get("changelog") or {}).get("histories", []):
            created = _parse_ts(history.get("created"))
            if not created or created < cutoff or (history.get("author") or {}).get("accountId") == me:
                continue
            event = _history_event(issue, history, me)
            if event:
                events.append(event)

        creator = f.get("creator") or {}
        created = _parse_ts(f.get("created"))
        if created and created >= cutoff and creator.get("accountId") and creator.get("accountId") != me:
            events.append({
                "id": f"n:{issue['id']}",
                "type": "created",
                "timestamp": f.get("created"),
                "actor": _format_user(creator),
                "issue": _issue_ref(issue),
                "direct": assigned_to_me,
            })

    for e in events:
        e["epochMs"] = int((_parse_ts(e["timestamp"]) or cutoff).timestamp() * 1000)
    events.sort(key=lambda e: (-e["epochMs"], e["id"]))
    return me, events[:MAX_EVENTS]


# Built feeds per window, reused for paging and polling: (built_at monotonic, accountId, events).
_cache: dict[tuple[int, int], tuple[float, str, list[dict]]] = {}


def _cursor(event: dict) -> str:
    return f"{event['epochMs']}|{event['id']}"


def _after_cursor(events: list[dict], cursor: str) -> list[dict]:
    """Events strictly older than the cursor (stable even when newer events were added since)."""
    ms_raw, _, event_id = cursor.partition("|")
    try:
        ms = int(ms_raw)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid cursor")
    return [e for e in events if (-e["epochMs"], e["id"]) > (-ms, event_id)]


@router.get("")
async def list_notifications(
    request: Request,
    days: int = Query(default=14, ge=1, le=30),
    max_issues: int = Query(default=40, ge=1, le=100),
    limit: int = Query(default=20, ge=1, le=100),
    cursor: str | None = Query(default=None, max_length=200),
):
    """One page of recent activity by others on issues that involve the current user.

    The first page (no cursor) rebuilds the feed when the cached one is older than FRESH_SECONDS;
    later pages page through the same cached feed. `index` (first page only) lists every event's
    id/epochMs/direct so the client can count unread and mark all read without loading all pages.
    """
    key = (days, max_issues)
    cached = _cache.get(key)
    now = time.monotonic()
    max_age = FRESH_SECONDS if cursor is None else CACHE_SECONDS
    if cached and now - cached[0] < max_age:
        me, events = cached[1], cached[2]
    else:
        me, events = await _build_feed(request, days, max_issues)
        _cache[key] = (now, me, events)

    remaining = _after_cursor(events, cursor) if cursor else events
    page = remaining[:limit]
    body = {
        "events": page,
        "nextCursor": _cursor(page[-1]) if len(remaining) > limit else None,
        "accountId": me,
        "days": days,
    }
    if cursor is None:
        body["index"] = [{"id": e["id"], "epochMs": e["epochMs"], "direct": e["direct"]} for e in events]
    return body
