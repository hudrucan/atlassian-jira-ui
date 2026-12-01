"""Notifications feed derived from Jira activity."""

from datetime import datetime, timedelta, timezone
import re
from unittest.mock import AsyncMock, patch

import pytest

from app.routers import notifications

ME = "acc-me"
ALICE = {"accountId": "acc-alice", "displayName": "Alice", "avatarUrls": {"48x48": "a.png"}}
SELF = {"accountId": ME, "displayName": "Me", "avatarUrls": {}}


@pytest.fixture(autouse=True)
def _fresh_cache():
    notifications._cache.clear()
    notifications._me.clear()
    yield
    notifications._cache.clear()
    notifications._me.clear()


def ts(hours_ago: float) -> str:
    t = datetime.now(timezone.utc) - timedelta(hours=hours_ago)
    return t.strftime("%Y-%m-%dT%H:%M:%S.000+0000")


def doc(*inline):
    return {"type": "doc", "version": 1, "content": [{"type": "paragraph", "content": list(inline)}]}


def issue(key="PROJ-1", assignee=SELF, comments=None, total=None, histories=None, created_h=400, creator=ALICE):
    comments = comments or []
    return {
        "id": "100" + key[-1],
        "key": key,
        "fields": {
            "summary": f"Summary {key}",
            "status": {"name": "In Progress", "statusCategory": {"key": "indeterminate"}},
            "issuetype": {"name": "Task"},
            "assignee": assignee,
            "reporter": ALICE,
            "creator": creator,
            "created": ts(created_h),
            "comment": {"comments": comments, "total": total if total is not None else len(comments)},
        },
        "changelog": {"histories": histories or []},
    }


def jira(issues, extra_comments=None, capped=False):
    async def fake(request, method, path, **kwargs):
        if path == "/myself":
            return {"accountId": ME}
        if path == "/search/jql":
            fake.jql = kwargs["params"]["jql"]
            fake.jqls = getattr(fake, "jqls", []) + [fake.jql]
            return {"issues": issues, **({"nextPageToken": "t"} if capped else {})}
        if path.endswith("/comment"):
            return {"comments": extra_comments or []}
        raise AssertionError(path)

    return AsyncMock(side_effect=fake)


async def feed(client, issues, extra_comments=None):
    mock = jira(issues, extra_comments)
    with patch("app.routers.notifications.authed_jira_request", mock):
        resp = await client.get("/api/notifications")
    assert resp.status_code == 200
    return resp.json()["events"], mock


@pytest.mark.asyncio
async def test_mention_reply_and_plain_comment(client):
    """Given comments by others, then mentions, replies to me and plain comments are typed; my own are skipped."""
    comments = [
        {"id": "1", "author": SELF, "created": ts(5), "body": doc({"type": "text", "text": "my question"})},
        {"id": "2", "author": ALICE, "created": ts(4), "parentId": "1", "body": doc({"type": "text", "text": "answer"})},
        {"id": "3", "author": ALICE, "created": ts(3), "body": doc({"type": "text", "text": "hey "}, {"type": "mention", "attrs": {"id": ME, "text": "@Me"}})},
        {"id": "4", "author": ALICE, "created": ts(2), "body": doc({"type": "text", "text": "fyi"})},
    ]
    events, _ = await feed(client, [issue(assignee=ALICE, comments=comments)])
    by_comment = {e["commentId"]: e for e in events if "commentId" in e}
    assert "1" not in by_comment
    assert by_comment["2"]["type"] == "reply" and by_comment["2"]["direct"]
    assert by_comment["3"]["type"] == "mention" and by_comment["3"]["excerpt"] == "hey @Me"
    assert by_comment["4"]["type"] == "comment" and not by_comment["4"]["direct"]  # not assigned to me
    assert [e["commentId"] for e in events] == ["4", "3", "2"]  # newest first


@pytest.mark.asyncio
async def test_changelog_events(client):
    """Given changelog entries, then assignments to me, status changes and updates become events; noise is dropped."""
    histories = [
        {"id": "h1", "author": ALICE, "created": ts(6), "items": [{"field": "assignee", "to": ME, "toString": "Me"}]},
        {"id": "h2", "author": ALICE, "created": ts(5), "items": [
            {"field": "status", "fromString": "To Do", "toString": "In Progress"},
            {"field": "resolution", "fromString": None, "toString": "Done"},
        ]},
        {"id": "h3", "author": ALICE, "created": ts(4), "items": [{"field": "Rank", "toString": "x"}]},
        {"id": "h4", "author": SELF, "created": ts(3), "items": [{"field": "priority", "toString": "High"}]},
        {"id": "h5", "author": ALICE, "created": ts(2), "items": [{"field": "labels", "fromString": "", "toString": "ui"}]},
    ]
    events, _ = await feed(client, [issue(histories=histories)])
    kinds = {e["id"].split(":")[-1]: e for e in events if e["id"].startswith("h:")}
    assert set(kinds) == {"h1", "h2", "h5"}
    assert kinds["h1"]["type"] == "assigned" and kinds["h1"]["direct"]
    assert kinds["h2"]["type"] == "status"
    assert [c["field"] for c in kinds["h2"]["changes"]] == ["Status"]  # resolution folded away
    assert kinds["h5"]["type"] == "update" and kinds["h5"]["changes"][0] == {"field": "Labels", "from": "", "to": "ui"}


@pytest.mark.asyncio
async def test_old_activity_and_new_issues(client):
    """Given activity older than the window, then it is excluded; a new issue by someone else is an event."""
    comments = [{"id": "9", "author": ALICE, "created": ts(24 * 20), "body": doc({"type": "text", "text": "old"})}]
    events, mock = await feed(client, [issue(comments=comments, created_h=10)])
    assert [e["type"] for e in events] == ["created"]
    assert "watcher = currentUser()" in mock.side_effect.jql and "comment ~ currentUser()" in mock.side_effect.jql
    assert re.search(r"updated >= -\d+m ORDER BY", mock.side_effect.jql)


@pytest.mark.asyncio
async def test_truncated_comments_fetch_the_newest(client):
    """Given search returned only part of the comments, then the newest are fetched and merged without duplicates."""
    first = {"id": "1", "author": ALICE, "created": ts(30), "body": doc({"type": "text", "text": "a"})}
    newest = {"id": "2", "author": ALICE, "created": ts(1), "body": doc({"type": "text", "text": "b"})}
    events, mock = await feed(client, [issue(comments=[first], total=25)], extra_comments=[newest, first])
    assert sorted(e["commentId"] for e in events) == ["1", "2"]
    assert any(call.args[2] == "/issue/PROJ-1/comment" for call in mock.call_args_list)


@pytest.mark.asyncio
async def test_days_is_bounded(client):
    """Given an out-of-range window, then the request is rejected."""
    resp = await client.get("/api/notifications?days=90")
    assert resp.status_code == 422


def comments_at(*hours_ago: float) -> list[dict]:
    return [
        {"id": f"c{h:g}", "author": ALICE, "created": ts(h), "body": doc({"type": "text", "text": f"{h}h"})}
        for h in hours_ago
    ]


def search_minutes(jql: str) -> int:
    return int(re.search(r"updated >= -(\d+)m", jql).group(1))


async def walk(client, mock, query=""):
    """Follow nextCursor to the end; returns the pages' comment ids."""
    pages, cursor = [], None
    with patch("app.routers.notifications.authed_jira_request", mock):
        for _ in range(20):
            url = "/api/notifications?" + query + (f"&cursor={cursor}" if cursor else "")
            body = (await client.get(url)).json()
            pages.append([e.get("commentId") for e in body["events"]])
            cursor = body["nextCursor"]
            if cursor is None:
                return pages
    raise AssertionError("never reached the end")


@pytest.mark.asyncio
async def test_first_page_only_asks_jira_for_its_window(client):
    """Given plenty of recent activity, then page 1 searches only the first window, not all 14 days."""
    mock = jira([issue(assignee=ALICE, comments=comments_at(*range(1, 20)))])
    with patch("app.routers.notifications.authed_jira_request", mock):
        body = (await client.get("/api/notifications?window_hours=24&min_events=5")).json()
    assert len(mock.side_effect.jqls) == 1
    assert search_minutes(mock.side_effect.jql) <= 24 * 60 + 2
    assert [e["commentId"] for e in body["events"]][:2] == ["c1", "c2"]
    assert body["nextCursor"]


@pytest.mark.asyncio
async def test_pages_walk_back_in_time_without_gaps_or_duplicates(client):
    """Given activity spread over two weeks, then pages come newest-first, each window older than the last, and end with no cursor."""
    hours = (1, 30, 100, 200, 300)
    mock = jira([issue(assignee=ALICE, comments=comments_at(*hours))])
    pages = await walk(client, mock, "window_hours=24&min_events=1")
    flat = [cid for page in pages for cid in page]
    assert flat == [f"c{h}" for h in hours]  # all present, in order, once
    assert pages[0] == ["c1"] and pages[1] == ["c30"]
    # later windows asked Jira for more history than the first one
    assert search_minutes(mock.side_effect.jqls[-1]) > search_minutes(mock.side_effect.jqls[0])


@pytest.mark.asyncio
async def test_sparse_window_is_widened_in_the_same_request(client):
    """Given nothing in the first window, then the request widens until it finds enough events."""
    mock = jira([issue(assignee=ALICE, comments=comments_at(100))])
    with patch("app.routers.notifications.authed_jira_request", mock):
        body = (await client.get("/api/notifications?window_hours=24&min_events=1")).json()
    assert [e["commentId"] for e in body["events"]] == ["c100"]
    assert len(mock.side_effect.jqls) > 1


@pytest.mark.asyncio
async def test_capped_search_does_not_loop(client):
    """Given Jira caps the issues, then the window stops at the oldest returned issue and paging continues from there."""
    capped = issue(assignee=ALICE, comments=comments_at(2))
    capped["fields"]["updated"] = ts(5)
    mock = jira([capped], capped=True)
    with patch("app.routers.notifications.authed_jira_request", mock):
        body = (await client.get("/api/notifications?window_hours=1&min_events=10")).json()
    assert [e["commentId"] for e in body["events"]] == ["c2"]
    # widening stopped once it reached the oldest returned issue (1h → 2h → 4h → 8h, capped at 5h)
    assert len(mock.side_effect.jqls) == 4
    oldest_ms = int(datetime.strptime(capped["fields"]["updated"], "%Y-%m-%dT%H:%M:%S.%f%z").timestamp() * 1000)
    assert int(body["nextCursor"]) == oldest_ms


@pytest.mark.asyncio
async def test_bad_cursor_is_rejected(client):
    """Given a malformed cursor, then 400."""
    with patch("app.routers.notifications.authed_jira_request", jira([])):
        resp = await client.get("/api/notifications?cursor=nope")
    assert resp.status_code == 400
