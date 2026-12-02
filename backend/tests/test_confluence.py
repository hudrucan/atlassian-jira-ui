"""Confluence (read-only) endpoints and Confluence links on issues."""

import json
from unittest.mock import AsyncMock, patch

import httpx
import pytest


def search_hit(page_id: str, title: str):
    return {
        "content": {"id": page_id, "title": title, "space": {"key": "ENG", "name": "Engineering"}},
        "title": f"@@@hl@@@{title}@@@endhl@@@",
        "excerpt": "some @@@hl@@@match@@@endhl@@@\n text",
        "lastModified": "2026-11-29T10:00:00.000Z",
        "url": f"/spaces/ENG/pages/{page_id}/{title}",
    }


def fake_confluence(routes: dict):
    async def fake(request, method, path, *, base=None, params=None, json=None):
        fake.calls.append((path, base, params))
        if path in routes:
            value = routes[path]
            if isinstance(value, Exception):
                raise value
            return value
        raise AssertionError(f"unexpected {path}")

    fake.calls = []
    return AsyncMock(side_effect=fake)


@pytest.mark.asyncio
async def test_recent_pages_are_recently_viewed_and_paged(client):
    """Given recently viewed pages, then they are listed with space and a next page offset."""
    mock = fake_confluence({"/wiki/rest/api/search": {"results": [search_hit("1", "Runbook")], "size": 1, "_links": {"next": "/x"}}})
    with patch("app.routers.confluence.authed_jira_request", mock):
        body = (await client.get("/api/confluence/recent?limit=1")).json()
    path, base, params = mock.side_effect.calls[0]
    assert base == "site" and "recentlyViewedContent" in params["cql"] and "type = page" in params["cql"]
    assert body["nextStart"] == 1
    page = body["results"][0]
    assert page == {
        "id": "1",
        "title": "Runbook",
        "space": {"key": "ENG", "name": "Engineering"},
        "excerpt": "some match text",
        "lastModified": "2026-11-29T10:00:00.000Z",
        "url": "https://test.atlassian.net/wiki/spaces/ENG/pages/1/Runbook",
    }


@pytest.mark.asyncio
async def test_search_quotes_the_query_and_ends_paging(client):
    """Given a query with quotes, then it is escaped in CQL; no next link means no next page."""
    mock = fake_confluence({"/wiki/rest/api/search": {"results": [search_hit("2", "Chat")], "size": 1, "_links": {}}})
    with patch("app.routers.confluence.authed_jira_request", mock):
        body = (await client.get('/api/confluence/search?q=chat "v2"&start=25')).json()
    params = mock.side_effect.calls[0][2]
    assert params["cql"] == 'type = page AND siteSearch ~ "chat \\"v2\\""'
    assert params["start"] == 25
    assert body["nextStart"] is None


@pytest.mark.asyncio
async def test_page_has_adf_space_author_and_attachments(client):
    """Given a page, then its ADF body is parsed and attachments point at the proxy with their media ids."""
    adf = {"type": "doc", "version": 1, "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Hi"}]}]}
    routes = {
        "/wiki/api/v2/pages/42": {
            "id": "42",
            "title": "Design",
            "spaceId": "7",
            "createdAt": "2026-11-01T00:00:00Z",
            "version": {"number": 3, "createdAt": "2026-11-20T00:00:00Z", "authorId": "acc-1"},
            "body": {"atlas_doc_format": {"value": json.dumps(adf)}},
            "_links": {"base": "https://test.atlassian.net/wiki", "webui": "/spaces/ENG/pages/42/Design"},
        },
        "/wiki/api/v2/spaces/7": {"key": "ENG", "name": "Engineering", "homepageId": 1},
        "/wiki/api/v2/pages/42/ancestors": {"results": [{"id": 1, "type": "page"}, {"id": 9, "type": "folder"}]},
        "/wiki/api/v2/pages/42/attachments": {"results": [
            {"id": "att9", "title": "diagram.png", "mediaType": "image/png", "fileSize": 1234, "fileId": "uuid-9", "createdAt": "2026-11-02T00:00:00Z"},
        ]},
        "/user": {"accountId": "acc-1", "displayName": "Alice", "avatarUrls": {"48x48": "a.png"}},
    }
    with patch("app.routers.confluence.authed_jira_request", fake_confluence(routes)):
        page = (await client.get("/api/confluence/pages/42")).json()
    assert page["adf"] == adf
    assert page["space"] == {"key": "ENG", "name": "Engineering"}
    assert page["spaceId"] == "7" and page["homepageId"] == "1"
    assert page["ancestors"] == [{"id": "1", "type": "page"}, {"id": "9", "type": "folder"}]
    assert page["version"]["number"] == 3 and page["version"]["author"]["displayName"] == "Alice"
    assert page["url"] == "https://test.atlassian.net/wiki/spaces/ENG/pages/42/Design"
    assert page["attachments"] == [{
        "id": "att9", "filename": "diagram.png", "mimeType": "image/png", "size": 1234,
        "created": "2026-11-02T00:00:00Z", "author": None, "hasThumbnail": False,
        "mediaId": "uuid-9", "url": "/api/confluence/pages/42/attachments/att9",
    }]

    # Opening it in Taskara puts it first in Recent (Confluence doesn't count API reads as views).
    recent = {"/wiki/rest/api/search": {"results": [search_hit("5", "Runbook"), search_hit("42", "Design")], "size": 2, "_links": {}}}
    with patch("app.routers.confluence.authed_jira_request", fake_confluence(recent)):
        body = (await client.get("/api/confluence/recent")).json()
    assert [(r["id"], r["title"]) for r in body["results"]] == [("42", "Design"), ("5", "Runbook")]
    assert body["results"][0]["space"] == {"key": "ENG", "name": "Engineering"}


@pytest.mark.asyncio
async def test_recent_lists_taskara_views_first_without_repeats_or_losing_any(client):
    """Given pages opened in Taskara and Confluence's own list, then Taskara's come first (newest first),
    repeats are dropped, old views expire, and Confluence results cut by the limit come on the next page."""
    from app import state_store
    import time
    now = time.time()
    view = lambda i, t: {"id": i, "title": f"T{i}", "space": {"key": "", "name": ""}, "excerpt": "", "lastModified": None, "url": None, "viewedAt": t}  # noqa: E731
    state_store.save("confluence_views", [view("A", now), view("B", now - 60), view("OLD", now - 40 * 86400)])
    remote = [search_hit("B", "T-B"), search_hit("C", "C"), search_hit("D", "D")]
    mock = fake_confluence({"/wiki/rest/api/search": {"results": remote, "size": 3, "_links": {"next": "/more"}}})
    with patch("app.routers.confluence.authed_jira_request", mock):
        body = (await client.get("/api/confluence/recent?limit=3")).json()
    assert [r["id"] for r in body["results"]] == ["A", "B", "C"]  # OLD expired, B not repeated
    assert body["nextStart"] == 2  # D (index 2 of Confluence's page) wasn't shown yet
    assert len(mock.side_effect.calls) == 1  # still one Confluence call


@pytest.mark.asyncio
async def test_missing_page_is_404(client):
    """Given Confluence answers 404, then so do we."""
    err = httpx.HTTPStatusError("nope", request=httpx.Request("GET", "http://x"), response=httpx.Response(404))
    with patch("app.routers.confluence.authed_jira_request", fake_confluence({"/wiki/api/v2/pages/5": err})):
        resp = await client.get("/api/confluence/pages/5")
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_ids_are_validated(client):
    """Given non-numeric page ids or odd attachment ids, then they never reach Confluence."""
    assert (await client.get("/api/confluence/pages/..%2Fadmin")).status_code in (404, 422)
    assert (await client.get("/api/confluence/pages/1/attachments/../../x")).status_code in (404, 422)
    assert (await client.get("/api/confluence/pages/1/attachments/9")).status_code == 422


@pytest.mark.asyncio
async def test_attachment_is_proxied_from_confluence(client):
    """Given a page attachment, then the proxy streams Confluence's download path."""
    upstream = httpx.Response(200, headers={"content-type": "image/png"}, content=b"png")
    with patch("app.routers.attachments.authed_jira_stream", AsyncMock(return_value=upstream)) as stream:
        resp = await client.get("/api/confluence/pages/42/attachments/att9")
    assert resp.status_code == 200 and resp.content == b"png"
    assert stream.call_args.args[1] == "/wiki/rest/api/content/42/child/attachment/att9/download"
    assert resp.headers["content-disposition"].startswith("inline")


@pytest.mark.asyncio
async def test_issue_confluence_links(client):
    """Given remote links, then only Confluence pages are returned with their page ids."""
    links = [
        {"id": 1, "application": {"type": "com.atlassian.confluence"}, "object": {"title": "Spec", "url": "https://test.atlassian.net/wiki/pages/viewpage.action?pageId=123"}},
        {"id": 2, "object": {"title": "Design", "url": "https://test.atlassian.net/wiki/spaces/ENG/pages/456/Design"}},
        {"id": 3, "object": {"title": "GitHub PR", "url": "https://github.com/org/repo/pull/1"}},
    ]
    with patch("app.routers.issues.authed_jira_request", AsyncMock(return_value=links)):
        body = (await client.get("/api/issues/PROJ-1/confluence")).json()
    assert [(p["pageId"], p["title"]) for p in body] == [("123", "Spec"), ("456", "Design")]


def comment(cid: str, author: str, created: str, text: str, parent: str | None = None, **ext):
    """A v1 comment as /content/{id}/child/comment?depth=all returns it."""
    body = {"type": "doc", "version": 1, "content": [{"type": "paragraph", "content": [{"type": "text", "text": text}]}]}
    return {
        "id": cid, "history": {"createdBy": {"accountId": author}, "createdDate": created},
        "body": {"atlas_doc_format": {"value": json.dumps(body)}},
        "ancestors": [{"type": "page", "id": "42"}, *([{"type": "comment", "id": parent}] if parent else [])],
        "extensions": {"location": "footer", **ext},
    }


COMMENTS_PATH = "/wiki/rest/api/content/42/child/comment"


@pytest.mark.asyncio
async def test_page_comments_footer_and_inline_with_replies_in_one_call(client):
    """Given footer and inline comments with replies, then threads come oldest-first with authors, selection
    and resolution, from one Confluence call (plus one for authors)."""
    routes = {
        COMMENTS_PATH: {"results": [
            comment("f2", "acc-2", "2026-11-03T00:00:00Z", "second"),
            comment("f1", "acc-1", "2026-11-01T00:00:00Z", "first"),
            comment("i1", "acc-2", "2026-11-02T00:00:00Z", "typo?", location="inline",
                    resolution={"status": "resolved"}, inlineProperties={"originalSelection": "teh quick", "markerRef": "m-1"}),
            comment("i2", "acc-1", "2026-11-05T00:00:00Z", "still open?", location="inline",
                    resolution={"status": "reopened"}, inlineProperties={"originalSelection": "the flow", "markerRef": "m-2"}),
            comment("r1", "acc-2", "2026-11-04T00:00:00Z", "reply", parent="f1"),
        ], "_links": {}},
        "/user/bulk": {"values": [
            {"accountId": "acc-1", "displayName": "Alice", "avatarUrls": {"48x48": "a.png"}},
            {"accountId": "acc-2", "displayName": "Bob", "avatarUrls": {}},
        ]},
    }
    mock = fake_confluence(routes)
    with patch("app.routers.confluence.authed_jira_request", mock):
        body = (await client.get("/api/confluence/pages/42/comments")).json()

    assert [c["id"] for c in body["footer"]] == ["f1", "f2"]
    first = body["footer"][0]
    assert first["author"]["displayName"] == "Alice"
    assert first["adf"]["content"][0]["content"][0]["text"] == "first"
    assert [(r["id"], r["author"]["displayName"]) for r in first["replies"]] == [("r1", "Bob")]
    assert body["inline"][0] == {
        "id": "i1", "author": {"accountId": "acc-2", "displayName": "Bob", "avatarUrl": ""},
        "created": "2026-11-02T00:00:00Z", "adf": body["inline"][0]["adf"],
        "selection": "teh quick", "markerRef": "m-1", "resolved": True, "replies": [],
    }
    assert body["inline"][1]["resolved"] is False  # reopened counts as open
    paths = [path for path, *_ in mock.side_effect.calls]
    assert paths.count(COMMENTS_PATH) == 1 and paths.count("/user/bulk") == 1 and len(paths) == 2
    params = mock.side_effect.calls[0][2]
    assert params["depth"] == "all" and "extensions.inlineProperties" in params["expand"]


@pytest.mark.asyncio
async def test_page_comments_follow_pages_up_to_a_cap(client):
    """Given more comments than one page holds, then the next page is fetched, at most MAX_COMMENT_PAGES."""
    from app.routers import confluence
    calls = []

    async def fake(request, method, path, *, base=None, params=None, json=None):
        calls.append(params)
        if path == "/user/bulk":
            return {"values": []}
        return {"results": [comment(f"c{params['start']}", "a", "2026-11-01T00:00:00Z", "x")], "_links": {"next": "/more"}}

    with patch("app.routers.confluence.authed_jira_request", AsyncMock(side_effect=fake)):
        body = (await client.get("/api/confluence/pages/42/comments")).json()
    assert len(body["footer"]) == confluence.MAX_COMMENT_PAGES
    assert [p["start"] for p in calls if "depth" in p] == list(range(confluence.MAX_COMMENT_PAGES))


@pytest.mark.asyncio
async def test_page_comments_tolerate_failures(client):
    """Given Confluence refuses the comments, then the page just has no comments."""
    err = httpx.HTTPStatusError("nope", request=httpx.Request("GET", "http://x"), response=httpx.Response(403))
    with patch("app.routers.confluence.authed_jira_request", fake_confluence({COMMENTS_PATH: err})):
        body = (await client.get("/api/confluence/pages/42/comments")).json()
    assert body == {"footer": [], "inline": []}


@pytest.mark.asyncio
async def test_tree_children_of_a_page_or_folder(client):
    """Given a page's direct children, then pages and folders come in order (others dropped) with a next cursor."""
    routes = {
        "/wiki/api/v2/pages/1/direct-children": {
            "results": [
                {"id": 5, "type": "folder", "title": "Sprint Planning", "status": "current"},
                {"id": 6, "type": "page", "title": "Decision log", "status": "current"},
                {"id": 7, "type": "whiteboard", "title": "Board", "status": "current"},
                {"id": 8, "type": "page", "title": "Old", "status": "archived"},
            ],
            "_links": {"next": "/wiki/api/v2/pages/1/direct-children?limit=100&cursor=abc%3D%3D"},
        },
        "/wiki/api/v2/folders/5/direct-children": {"results": [{"id": 50, "type": "page", "title": "Retro"}]},
    }
    mock = fake_confluence(routes)
    with patch("app.routers.confluence.authed_jira_request", mock):
        page_kids = (await client.get("/api/confluence/tree/page/1")).json()
        folder_kids = (await client.get("/api/confluence/tree/folder/5?cursor=abc==")).json()
    assert page_kids == {
        "items": [{"id": "5", "type": "folder", "title": "Sprint Planning"}, {"id": "6", "type": "page", "title": "Decision log"}],
        "nextCursor": "abc==",
    }
    assert folder_kids == {"items": [{"id": "50", "type": "page", "title": "Retro"}], "nextCursor": None}
    assert mock.side_effect.calls[1][2]["cursor"] == "abc=="


@pytest.mark.asyncio
async def test_tree_rejects_other_kinds(client):
    """Given an unknown node kind or id, then 422 before reaching Confluence."""
    assert (await client.get("/api/confluence/tree/space/1")).status_code == 422
    assert (await client.get("/api/confluence/tree/page/abc")).status_code == 422
