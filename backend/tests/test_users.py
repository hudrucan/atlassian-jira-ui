"""User endpoints (myself + mention search)."""

import httpx
import pytest
from unittest.mock import patch, AsyncMock

PATCH_TARGET = "app.routers.users.authed_jira_request"

USERS = [
    {"accountId": "a1", "displayName": "Alice", "avatarUrls": {"48x48": "x"}, "active": True, "accountType": "atlassian"},
    {"accountId": "bot", "displayName": "Automation", "avatarUrls": {}, "active": True, "accountType": "app"},
    {"accountId": "old", "displayName": "Gone", "avatarUrls": {}, "active": False, "accountType": "atlassian"},
]


@pytest.mark.asyncio
async def test_search_scoped_to_issue_filters_apps_and_inactive(client):
    """Given an issue key, when searching, then Jira's viewissue search is used and only active humans return."""
    with patch(PATCH_TARGET, new_callable=AsyncMock, return_value=USERS) as mock:
        resp = await client.get("/api/users/search", params={"query": "al", "issue_key": "BAH-1"})

    assert resp.status_code == 200
    assert [u["accountId"] for u in resp.json()] == ["a1"]
    assert mock.call_args.args[1:] == ("GET", "/user/viewissue/search")
    assert mock.call_args.kwargs["params"] == {"query": "al", "maxResults": 8, "issueKey": "BAH-1"}


@pytest.mark.asyncio
async def test_search_without_issue_uses_global_search(client):
    """Given no issue key, when searching, then the global user search is used."""
    with patch(PATCH_TARGET, new_callable=AsyncMock, return_value=[]) as mock:
        await client.get("/api/users/search", params={"query": "al"})

    assert mock.call_args.args[2] == "/user/search"


@pytest.mark.asyncio
async def test_search_failure_returns_empty_list(client):
    """Given Jira refuses the search, then an empty list is returned instead of an error."""
    err = httpx.HTTPStatusError("x", request=httpx.Request("GET", "https://x"), response=httpx.Response(403, text="no"))
    with patch(PATCH_TARGET, new_callable=AsyncMock, side_effect=err):
        resp = await client.get("/api/users/search", params={"query": "al", "issue_key": "BAH-1"})

    assert resp.status_code == 200
    assert resp.json() == []


@pytest.mark.asyncio
async def test_invalid_issue_key_rejected(client):
    """Given a malformed issue key, then 422."""
    with patch(PATCH_TARGET, new_callable=AsyncMock) as mock:
        resp = await client.get("/api/users/search", params={"query": "al", "issue_key": "../x"})

    assert resp.status_code == 422
    mock.assert_not_called()
