"""Comment endpoint tests."""

import httpx
import pytest
from unittest.mock import patch, AsyncMock

ADF = {
    "type": "doc",
    "version": 1,
    "content": [{"type": "paragraph", "content": [{"type": "text", "text": "hi"}]}],
}

JIRA_COMMENT = {
    "id": "10500",
    "author": {
        "accountId": "u1",
        "displayName": "Alice",
        "avatarUrls": {"48x48": "https://a.png"},
    },
    "updateAuthor": {
        "accountId": "u1",
        "displayName": "Alice",
        "avatarUrls": {"48x48": ""},
    },
    "body": ADF,
    "created": "2026-11-01T10:00:00.000+0000",
    "updated": "2026-11-01T10:00:00.000+0000",
}

PATCH_TARGET = "app.routers.comments.authed_jira_request"


@pytest.mark.asyncio
async def test_list_comments_newest_first(client):
    """Given an issue with comments, when GET comments, then return normalized comments ordered newest first."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        mock.return_value = {"comments": [JIRA_COMMENT], "total": 1, "startAt": 0}
        resp = await client.get("/api/issues/PROJ-1/comments")

    assert resp.status_code == 200
    data = resp.json()
    assert data["total"] == 1
    c = data["comments"][0]
    assert c["id"] == "10500"
    assert c["author"]["displayName"] == "Alice"
    assert c["bodyAdf"] == ADF
    args = mock.call_args
    assert args.args[1:] == ("GET", "/issue/PROJ-1/comment")
    assert args.kwargs["params"] == {
        "startAt": 0,
        "maxResults": 50,
        "orderBy": "-created",
    }


@pytest.mark.asyncio
async def test_list_comments_ascending_and_paging(client):
    """Given order=asc and paging params, when GET comments, then forward them to Jira."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        mock.return_value = {"comments": [], "total": 0}
        resp = await client.get(
            "/api/issues/PROJ-1/comments",
            params={"order": "asc", "start_at": 50, "max_results": 25},
        )

    assert resp.status_code == 200
    assert mock.call_args.kwargs["params"] == {
        "startAt": 50,
        "maxResults": 25,
        "orderBy": "created",
    }


@pytest.mark.asyncio
async def test_add_comment_posts_adf_body(client):
    """Given an ADF body, when POST comment, then Jira receives it as `body` and the new comment is returned."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        mock.return_value = JIRA_COMMENT
        resp = await client.post("/api/issues/PROJ-1/comments", json={"body_adf": ADF})

    assert resp.status_code == 200
    assert resp.json()["id"] == "10500"
    assert mock.call_args.args[1:] == ("POST", "/issue/PROJ-1/comment")
    assert mock.call_args.kwargs["json"] == {"body": ADF}


@pytest.mark.asyncio
async def test_add_comment_rejects_empty_doc(client):
    """Given an empty ADF doc, when POST comment, then 422 and Jira is not called."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        resp = await client.post(
            "/api/issues/PROJ-1/comments",
            json={"body_adf": {"type": "doc", "content": []}},
        )

    assert resp.status_code == 422
    mock.assert_not_called()


@pytest.mark.asyncio
async def test_update_comment_puts_body(client):
    """Given an existing comment, when PUT, then Jira PUT is called on that comment id."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        mock.return_value = JIRA_COMMENT
        resp = await client.put(
            "/api/issues/PROJ-1/comments/10500", json={"body_adf": ADF}
        )

    assert resp.status_code == 200
    assert mock.call_args.args[1:] == ("PUT", "/issue/PROJ-1/comment/10500")


@pytest.mark.asyncio
async def test_delete_comment(client):
    """Given an existing comment, when DELETE, then Jira DELETE is called and ok is returned."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        mock.return_value = None
        resp = await client.delete("/api/issues/PROJ-1/comments/10500")

    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "key": "PROJ-1", "id": "10500"}
    assert mock.call_args.args[1:] == ("DELETE", "/issue/PROJ-1/comment/10500")


@pytest.mark.asyncio
async def test_comment_id_must_be_numeric(client):
    """Given a non-numeric comment id, when DELETE, then 422 and Jira is not called."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        resp = await client.delete("/api/issues/PROJ-1/comments/abc")

    assert resp.status_code == 422
    mock.assert_not_called()


@pytest.mark.asyncio
async def test_jira_error_status_is_surfaced(client):
    """Given Jira rejects the edit (403), when PUT, then the client sees 403 rather than 500."""
    err = httpx.HTTPStatusError(
        "forbidden",
        request=httpx.Request("PUT", "https://x"),
        response=httpx.Response(403, text="You do not have permission"),
    )
    with patch(PATCH_TARGET, new_callable=AsyncMock, side_effect=err):
        resp = await client.put(
            "/api/issues/PROJ-1/comments/10500", json={"body_adf": ADF}
        )

    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_list_comments_exposes_parent_id(client):
    """Given a threaded reply, when GET comments, then parentId is a string (None for roots)."""
    reply = {**JIRA_COMMENT, "id": "10501", "parentId": 10500}
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        mock.return_value = {"comments": [reply, JIRA_COMMENT], "total": 2}
        resp = await client.get("/api/issues/PROJ-1/comments")

    comments = resp.json()["comments"]
    assert comments[0]["parentId"] == "10500"
    assert comments[1]["parentId"] is None


@pytest.mark.asyncio
async def test_reply_sends_parent_id(client):
    """Given parent_id, when POST comment, then Jira gets an integer parentId and threaded=True if honoured."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        mock.return_value = {**JIRA_COMMENT, "id": "10501", "parentId": 10500}
        resp = await client.post("/api/issues/PROJ-1/comments", json={"body_adf": ADF, "parent_id": "10500"})

    assert resp.status_code == 200
    assert mock.call_args.kwargs["json"] == {"body": ADF, "parentId": 10500}
    assert resp.json()["parentId"] == "10500"
    assert resp.json()["threaded"] is True


@pytest.mark.asyncio
async def test_reply_flags_when_jira_ignores_parent(client):
    """Given Jira creates the reply without a parent, then threaded=False so the UI can say so."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        mock.return_value = {**JIRA_COMMENT, "id": "10501"}
        resp = await client.post("/api/issues/PROJ-1/comments", json={"body_adf": ADF, "parent_id": "10500"})

    assert resp.json()["threaded"] is False


@pytest.mark.asyncio
async def test_parent_id_must_be_numeric(client):
    """Given a non-numeric parent_id, when POST comment, then 422 and Jira is not called."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        resp = await client.post("/api/issues/PROJ-1/comments", json={"body_adf": ADF, "parent_id": "x"})

    assert resp.status_code == 422
    mock.assert_not_called()
