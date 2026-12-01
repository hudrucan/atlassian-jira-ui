"""Notifications feed built from Jira activity.

Atlassian's notification inbox (the bell) isn't reachable with an API token, so the feed is
derived from issues that involve the current user (assignee, reporter, watcher, or mentioned in
a comment) and were updated recently: their comments and changelog become events, minus the user's own actions.
Read/unread state is kept here (shared by every device): everything at or before `before` is read,
plus individually opened event ids. The feed is paged by time window (newest first), and
each page only asks Jira for what that window needs — nothing is loaded until it is scrolled to.

"direct" marks what is about the user specifically: @mentions, replies to their comments,
assignments to them, and comments/new issues on issues assigned to them.
"""

import asyncio
import json
import logging
import time
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .. import confluence_activity, notify_hub, state_store
from ..deps import authed_jira_request
from .issues import _format_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/notifications", tags=["notifications"])

# Mine, watched, or mentioning me in a comment (Jira doesn't make a mention a watcher).
INVOLVING_ME = (
    "(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()"
    " OR comment ~ currentUser())"
)
MAX_EVENTS = 200
# The newest page is reused for this long (polling); older pages change rarely.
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


async def _window_events(request: Request, me: str, start: datetime, end: datetime, max_issues: int) -> tuple[datetime, list[dict]]:
    """Events by others with start <= time < end, newest first.

    Only issues updated since `start` can hold such events, so that is all we ask Jira for. If
    Jira caps the result, issues we didn't get are older than the oldest one we did, so `start`
    is raised to that issue's update time to keep the window complete. Returns the effective start.
    """
    minutes = int((datetime.now(timezone.utc) - start).total_seconds() // 60) + 1
    try:
        search = await authed_jira_request(
            request,
            "GET",
            "/search/jql",
            params={
                # Relative minutes keep this independent of the Jira user's time zone.
                "jql": f"{INVOLVING_ME} AND updated >= -{minutes}m ORDER BY updated DESC",
                "maxResults": max_issues,
                "fields": "summary,status,issuetype,assignee,reporter,creator,created,updated,comment",
                "expand": "changelog",
            },
        )
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=e.response.status_code, detail="Jira request failed") from e

    issues = (search or {}).get("issues", [])
    if (search or {}).get("nextPageToken") and issues:
        oldest = _parse_ts((issues[-1].get("fields") or {}).get("updated"))
        if oldest and oldest > start:
            start = _ms_floor(oldest)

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
        events += _comment_events(issue, comments, me, start, assigned_to_me)

        for history in (issue.get("changelog") or {}).get("histories", []):
            created = _parse_ts(history.get("created"))
            if not created or created < start or (history.get("author") or {}).get("accountId") == me:
                continue
            event = _history_event(issue, history, me)
            if event:
                events.append(event)

        creator = f.get("creator") or {}
        created = _parse_ts(f.get("created"))
        if created and created >= start and creator.get("accountId") and creator.get("accountId") != me:
            events.append({
                "id": f"n:{issue['id']}",
                "type": "created",
                "timestamp": f.get("created"),
                "actor": _format_user(creator),
                "issue": _issue_ref(issue),
                "direct": assigned_to_me,
            })

    end_ms = int(end.timestamp() * 1000)
    for e in events:
        e["epochMs"] = int((_parse_ts(e["timestamp"]) or start).timestamp() * 1000)
    events = [e for e in events if e["epochMs"] < end_ms]
    events.sort(key=lambda e: (-e["epochMs"], e["id"]))
    return start, events


async def window_events_all(request: Request, me: str, start: datetime, end: datetime, max_issues: int) -> tuple[datetime, list[dict]]:
    """Jira and Confluence events in [start, end), newest first (fetched side by side).

    If either source capped its results, the window starts at the later of the two starts, so
    nothing between the window's start and its first event can be missing from a page.
    """
    (jira_start, jira_events), (conf_start, conf_events) = await asyncio.gather(
        _window_events(request, me, start, end, max_issues),
        confluence_activity.window_events(me, start, end),
    )
    effective = max(jira_start, conf_start)
    floor_ms = int(effective.timestamp() * 1000)
    events = [e for e in jira_events + conf_events if e["epochMs"] >= floor_ms]
    events.sort(key=lambda e: (-e["epochMs"], e["id"]))
    return effective, events


def _ms_floor(t: datetime) -> datetime:
    """Window edges sit on whole milliseconds so cursor round-trips never skip an event."""
    return t.replace(microsecond=t.microsecond // 1000 * 1000)


_me: dict[str, str] = {}
# Page results keyed by cursor ("" = newest page): (built_at monotonic, body).
_cache: dict[tuple[str, int, int], tuple[float, dict]] = {}


def invalidate_newest_page() -> None:
    """Drop cached newest pages so the next bell fetch sees what the watcher just noticed."""
    for key in [k for k in _cache if k[0] == ""]:
        del _cache[key]


async def _account_id(request: Request) -> str:
    if "id" not in _me:
        try:
            data = await authed_jira_request(request, "GET", "/myself")
        except httpx.HTTPStatusError as e:
            raise HTTPException(status_code=e.response.status_code, detail="Jira request failed") from e
        _me["id"] = (data or {}).get("accountId", "")
    return _me["id"]


@router.get("")
async def list_notifications(
    request: Request,
    days: int = Query(default=14, ge=1, le=30),
    window_hours: int = Query(default=48, ge=1, le=24 * 30),
    min_events: int = Query(default=15, ge=1, le=100),
    max_issues: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None, max_length=40),
):
    """One page of recent activity by others on issues (and Confluence pages) that involve me.

    Pages are time windows walking back from now to `days` ago: the first covers the last
    `window_hours`; `nextCursor` is where the next one ends. A window with fewer than
    `min_events` events is widened (doubled) in the same request so pages aren't near-empty.
    Each page asks Jira only for issues updated within reach of its window.
    """
    key = (cursor or "", days, window_hours)
    cached = _cache.get(key)
    max_age = FRESH_SECONDS if cursor is None else CACHE_SECONDS
    if cached and time.monotonic() - cached[0] < max_age:
        return cached[1]

    now = datetime.now(timezone.utc)
    horizon = now - timedelta(days=days)
    if cursor:
        try:
            end = datetime.fromtimestamp(int(cursor) / 1000, tz=timezone.utc)
        except (ValueError, OverflowError, OSError):
            raise HTTPException(status_code=400, detail="Invalid cursor")
    else:
        end = now + timedelta(minutes=1)

    me = await _account_id(request)
    span = timedelta(hours=window_hours)
    while True:
        requested = _ms_floor(max(end - span, horizon))
        start, events = await window_events_all(request, me, requested, end, max_issues)
        # Stop when the page is full enough, the horizon is reached, or Jira capped the issues
        # (widening again would return the same issues; the next page continues from there).
        if len(events) >= min_events or start <= horizon or start > requested:
            break
        span *= 2

    body = {
        "events": events[:MAX_EVENTS],
        "nextCursor": str(int(start.timestamp() * 1000)) if start > horizon else None,
        "accountId": me,
        "days": days,
    }
    _cache[key] = (time.monotonic(), body)
    return body


# ── Read state (shared by all devices) ──────────────────────────────────────

READ_STATE = "notifications-read"
MAX_READ_IDS = 500
DAY_MS = 86_400_000


def _now_ms() -> int:
    return int(time.time() * 1000)


def get_read_state() -> dict:
    """{"before": epoch ms, "ids": [...]}; the first use treats only the last 24h as unread."""
    state = state_store.load(READ_STATE, None)
    if not isinstance(state, dict) or not isinstance(state.get("before"), int) or not isinstance(state.get("ids"), list):
        state = {"before": _now_ms() - DAY_MS, "ids": []}
        state_store.save(READ_STATE, state)
    return state


def is_read(event: dict, state: dict) -> bool:
    return event.get("epochMs", 0) <= state["before"] or event.get("id") in state["ids"]


class MarkRead(BaseModel):
    ids: list[str] = Field(default_factory=list, max_length=MAX_READ_IDS)


class MarkAllRead(BaseModel):
    before: int = Field(ge=0)


@router.get("/read")
async def read_state():
    return get_read_state()


@router.post("/read")
async def mark_read(body: MarkRead):
    """Mark events read (adds to what other devices marked; never unmarks)."""
    state = get_read_state()
    new = [i[:100] for i in body.ids if i and i not in state["ids"]]
    if new:
        state["ids"] = (new + state["ids"])[:MAX_READ_IDS]
        state_store.save(READ_STATE, state)
        notify_hub.broadcast("read", state)
    return state


@router.post("/read-all")
async def mark_all_read(body: MarkAllRead):
    """Everything up to `before` is read; it only moves forward (and not past now)."""
    state = get_read_state()
    before = min(body.before, _now_ms() + 60_000)
    if before > state["before"]:
        state = {"before": before, "ids": state["ids"]}
        state_store.save(READ_STATE, state)
        notify_hub.broadcast("read", state)
    return state


# ── Live stream (SSE) ───────────────────────────────────────────────────────

HEARTBEAT_SECONDS = 25


def _sse(kind: str, data) -> str:
    return f"event: {kind}\ndata: {json.dumps(data, separators=(',', ':'))}\n\n"


@router.get("/stream")
async def stream(request: Request):
    """Server-sent events for open tabs: `notifications` (new activity, from the background
    watcher) and `read` (read state changed on any device). While a tab listens, it needn't poll."""
    queue = notify_hub.subscribe()

    async def events():
        try:
            yield "retry: 5000\n" + _sse("ready", {})
            while True:
                try:
                    kind, data = await asyncio.wait_for(queue.get(), timeout=HEARTBEAT_SECONDS)
                    yield _sse(kind, data)
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
                if await request.is_disconnected():
                    break
        finally:
            notify_hub.unsubscribe(queue)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
