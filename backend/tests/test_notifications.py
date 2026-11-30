"""Notifications feed derived from Jira activity."""

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest

from app.routers import notifications

ME = "acc-me"
ALICE = {"accountId": "acc-alice", "displayName": "Alice", "avatarUrls": {"48x48": "a.png"}}
SELF = {"accountId": ME, "displayName": "Me", "avatarUrls": {}}


@pytest.fixture(autouse=True)
def _fresh_cache():
    notifications._cache.clear()
    yield
    notifications._cache.clear()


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


def jira(issues, extra_comments=None):
    async def fake(request, method, path, **kwargs):
        if path == "/myself":
            return {"accountId": ME}
        if path == "/search/jql":
            fake.jql = kwargs["params"]["jql"]
            return {"issues": issues}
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
    assert "watcher = currentUser()" in mock.side_effect.jql and "updated >= -14d" in mock.side_effect.jql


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


def many_comments(n: int) -> list[dict]:
    return [
        {"id": str(i), "author": ALICE, "created": ts(i + 1), "body": doc({"type": "text", "text": f"c{i}"})}
        for i in range(n)
    ]


@pytest.mark.asyncio
async def test_pages_with_cursor_and_index(client):
    """Given 25 events, then page 1 has 10 + an index of all 25, and the cursor walks the rest from cache."""
    mock = jira([issue(assignee=ALICE, comments=many_comments(25))])
    with patch("app.routers.notifications.authed_jira_request", mock):
        first = (await client.get("/api/notifications?limit=10")).json()
        assert [e["commentId"] for e in first["events"]] == [str(i) for i in range(10)]
        assert len(first["index"]) == 25 and first["nextCursor"]
        searches = sum(1 for c in mock.call_args_list if c.args[2] == "/search/jql")

        second = (await client.get(f"/api/notifications?limit=10&cursor={first['nextCursor']}")).json()
        third = (await client.get(f"/api/notifications?limit=10&cursor={second['nextCursor']}")).json()

    assert [e["commentId"] for e in second["events"]] == [str(i) for i in range(10, 20)]
    assert [e["commentId"] for e in third["events"]] == [str(i) for i in range(20, 25)]
    assert third["nextCursor"] is None
    assert "index" not in second
    # later pages came from the cached feed, not new Jira searches
    assert sum(1 for c in mock.call_args_list if c.args[2] == "/search/jql") == searches


@pytest.mark.asyncio
async def test_cursor_is_stable_when_newer_events_arrive(client):
    """Given a cursor from an older snapshot, when the feed gains newer events, then paging continues after the cursor."""
    with patch("app.routers.notifications.authed_jira_request", jira([issue(assignee=ALICE, comments=many_comments(4))])):
        first = (await client.get("/api/notifications?limit=2")).json()
    notifications._cache.clear()
    newer = {"id": "99", "author": ALICE, "created": ts(0.1), "body": doc({"type": "text", "text": "new"})}
    with patch("app.routers.notifications.authed_jira_request", jira([issue(assignee=ALICE, comments=[newer] + many_comments(4))])):
        second = (await client.get(f"/api/notifications?limit=2&cursor={first['nextCursor']}")).json()
    assert [e["commentId"] for e in second["events"]] == ["2", "3"]


@pytest.mark.asyncio
async def test_bad_cursor_is_rejected(client):
    """Given a malformed cursor, then 400."""
    with patch("app.routers.notifications.authed_jira_request", jira([])):
        resp = await client.get("/api/notifications?cursor=nope")
    assert resp.status_code == 400
