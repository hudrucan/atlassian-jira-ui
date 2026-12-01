"""Confluence activity in the notifications feed."""

import json
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest

from app import confluence_activity
from app.routers import notifications, push

ME = "me-1"


def _when(minutes_ago: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def _adf(text: str, mention: str | None = None) -> str:
    content = [{"type": "text", "text": text}]
    if mention:
        content.insert(0, {"type": "mention", "attrs": {"id": mention, "text": "@Me"}})
    return json.dumps({"type": "doc", "content": [{"type": "paragraph", "content": content}]})


def _comment(cid, page_id, page_title, *, by="alice", minutes_ago=5, text="Looks good", mention=None, parent=None):
    return {"content": {
        "id": cid, "type": "comment",
        "version": {"by": {"accountId": by, "displayName": by.title(), "profilePicture": {"path": f"/wiki/aa-avatar/{by}"}}, "when": _when(minutes_ago), "number": 1},
        "container": {"id": page_id, "type": "page", "title": page_title},
        "ancestors": [{"id": parent, "type": "comment"}] if parent else [],
        "body": {"atlas_doc_format": {"value": _adf(text, mention)}},
    }}


def _page(pid, title, *, by="bob", minutes_ago=10, number=3, message=""):
    return {"content": {
        "id": pid, "type": "page", "title": title,
        "version": {"by": {"accountId": by, "displayName": by.title()}, "when": _when(minutes_ago), "number": number, "message": message},
    }}


class FakeConfluence:
    def __init__(self, found=(), mentioned=(), mine=("P-MINE",), watched=("P-WATCH",), my_comments=(("C-MINE", "P-OTHER"),)):
        self.found, self.mentioned = list(found), list(mentioned)
        self.mine, self.watched, self.my_comments = mine, watched, my_comments
        self.cql: list[str] = []

    async def __call__(self, request, method, path, **kw):
        if path == "/myself":
            return {"accountId": ME}
        cql = kw["params"]["cql"]
        self.cql.append(cql)
        if "watcher = currentUser() OR creator = currentUser()) ORDER BY" in cql:  # scope: my/watched pages
            pages = [{"content": {"id": p, "history": {"createdBy": {"accountId": ME}}}} for p in self.mine]
            pages += [{"content": {"id": p, "history": {"createdBy": {"accountId": "someone"}}}} for p in self.watched]
            return {"results": pages}
        if "creator = currentUser() AND lastmodified" in cql and cql.startswith("type = comment"):  # scope: my comments
            return {"results": [{"content": {"id": c, "container": {"id": p}}} for c, p in self.my_comments]}
        if "mention = currentUser() AND lastmodified" in cql and "container" not in cql:
            return {"results": self.mentioned}
        return {"results": self.found, "totalSize": len(self.found)}


@pytest.fixture
def confluence():
    fake = FakeConfluence()
    notifications._me.clear()
    with patch("app.confluence_activity.authed_jira_request", new_callable=AsyncMock, side_effect=fake.__call__), \
         patch("app.routers.notifications.authed_jira_request", new_callable=AsyncMock, side_effect=fake.__call__):
        yield fake
    notifications._me.clear()


async def _events(fake) -> list[dict]:
    now = datetime.now(timezone.utc)
    _, events = await confluence_activity.window_events(ME, now - timedelta(hours=2), now + timedelta(minutes=1))
    return events


@pytest.mark.asyncio
async def test_each_kind_of_confluence_activity_is_classified(confluence):
    """Given mentions, replies, comments and edits by others, then each becomes the right event."""
    confluence.found = [
        _comment("C1", "P-OTHER", "Design notes", text="please check", mention=ME),  # mentions me
        _comment("C2", "P-OTHER", "Design notes", text="agreed", parent="C-MINE"),   # replies to my comment
        _comment("C3", "P-MINE", "My RFC", text="one question"),                      # on my page
        _comment("C4", "P-WATCH", "Watched page", text="fyi"),                         # on a page I watch
        _page("P-WATCH", "Watched page", message="typo fixes"),                        # edit of a watched page
        _page("P-MENTION", "Release notes"),                                           # page that mentions me
        _comment("C5", "P-MINE", "My RFC", by=ME),                                     # my own: skipped
    ]
    confluence.mentioned = [{"content": {"id": "P-MENTION"}}]

    by_id = {e["id"]: e for e in await _events(confluence)}

    assert (by_id["cf:c:C1"]["type"], by_id["cf:c:C1"]["direct"]) == ("mention", True)
    assert (by_id["cf:c:C2"]["type"], by_id["cf:c:C2"]["direct"]) == ("reply", True)
    assert (by_id["cf:c:C3"]["type"], by_id["cf:c:C3"]["direct"]) == ("comment", True)
    assert (by_id["cf:c:C4"]["type"], by_id["cf:c:C4"]["direct"]) == ("comment", False)
    assert (by_id["cf:p:P-WATCH:3"]["type"], by_id["cf:p:P-WATCH:3"]["direct"]) == ("page", False)
    assert (by_id["cf:m:P-MENTION"]["type"], by_id["cf:m:P-MENTION"]["direct"]) == ("mention", True)
    assert "cf:c:C5" not in by_id
    c1 = by_id["cf:c:C1"]
    assert c1["page"] == {"id": "P-OTHER", "title": "Design notes"} and c1["commentId"] == "C1"
    assert c1["excerpt"].endswith("please check") and c1["actor"]["avatarUrl"].endswith("/wiki/aa-avatar/alice")


@pytest.mark.asyncio
async def test_search_covers_comments_inside_my_and_watched_pages(confluence):
    """Given my/watched pages, then the window search asks for comments inside them too."""
    await _events(confluence)
    window = next(c for c in confluence.cql if c.startswith("type in (page, blogpost, comment)"))
    assert "container in (P-MINE,P-WATCH,P-OTHER)" in window and "mention = currentUser()" in window


@pytest.mark.asyncio
async def test_feed_merges_jira_and_confluence_newest_first(client, confluence):
    """Given a Jira comment and a newer Confluence mention, then the bell lists both, newest first."""
    jira_issue = {"id": "100", "key": "PROJ-1", "fields": {
        "summary": "Login", "status": {"name": "To Do", "statusCategory": {"key": "new"}}, "issuetype": {"name": "Bug"},
        "assignee": {"accountId": ME}, "created": "2020-01-01T00:00:00.000+0000", "creator": {"accountId": ME},
        "comment": {"total": 1, "comments": [{"id": "9", "created": (datetime.now(timezone.utc) - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%S.000+0000"),
                                              "author": {"accountId": "carol", "displayName": "Carol"}, "body": {"type": "doc", "content": []}}]},
    }, "changelog": {"histories": []}}

    async def jira_and_confluence(request, method, path, **kw):
        if path == "/search/jql":
            return {"issues": [jira_issue]}
        return await confluence(request, method, path, **kw)

    confluence.found = [_comment("C1", "P-OTHER", "Design notes", mention=ME, minutes_ago=5)]
    with patch("app.routers.notifications.authed_jira_request", new_callable=AsyncMock, side_effect=jira_and_confluence):
        body = (await client.get("/api/notifications")).json()

    assert [e["id"] for e in body["events"]] == ["cf:c:C1", "c:100:9"]


@pytest.mark.asyncio
async def test_confluence_trouble_leaves_jira_notifications_working(client):
    """Given Confluence errors, then the feed still answers (with Jira events only)."""
    async def jira(request, method, path, **kw):
        return {"accountId": ME} if path == "/myself" else {"issues": []}

    with patch("app.routers.notifications.authed_jira_request", new_callable=AsyncMock, side_effect=jira), \
         patch("app.confluence_activity.authed_jira_request", new_callable=AsyncMock, side_effect=RuntimeError("no confluence")):
        resp = await client.get("/api/notifications")
    assert resp.status_code == 200 and resp.json()["events"] == []


def test_confluence_push_names_the_page():
    msg = push.message_for({
        "id": "cf:c:C1", "type": "mention", "actor": {"displayName": "Alice"}, "excerpt": "please check",
        "page": {"id": "P1", "title": "Design notes"}, "commentId": "C1",
    })
    assert msg["title"] == "Alice mentioned you"
    assert msg["body"] == "Design notes\nplease check"
    assert msg["data"] == {"id": "cf:c:C1", "pageId": "P1", "commentId": "C1"}
