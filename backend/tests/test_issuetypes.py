"""Issue type icon proxy."""

import pytest
from unittest.mock import AsyncMock, patch

import httpx

TYPES = [
    {"id": "10000", "name": "Epic", "iconUrl": "https://test.atlassian.net/rest/api/2/universal_avatar/view/type/issuetype/avatar/10307?size=medium"},
    {"id": "10001", "name": "Odd", "iconUrl": "https://evil.example.com/x.svg"},
]


@pytest.mark.asyncio
async def test_type_icon_is_proxied_from_own_site(client):
    """Given an issue type with a site avatar, then its bytes come back as an image; types and bytes are cached."""
    upstream = httpx.Response(200, headers={"content-type": "image/svg+xml"}, content=b"<svg/>")
    with patch("app.routers.issuetypes.authed_jira_request", new_callable=AsyncMock, return_value=TYPES) as types, \
         patch("app.icons.authed_jira_stream", new_callable=AsyncMock, return_value=upstream) as stream:
        resp = await client.get("/api/issuetypes/10000/icon")
        await client.get("/api/issuetypes/10000/icon")

    assert resp.status_code == 200
    assert resp.content == b"<svg/>"
    assert "sandbox" in resp.headers["content-security-policy"]
    assert stream.call_args.args[1] == "/rest/api/2/universal_avatar/view/type/issuetype/avatar/10307?size=medium"
    assert types.await_count == 1
    assert stream.await_count == 1  # the second request is served from the icon cache


@pytest.mark.asyncio
async def test_type_icon_off_site_or_unknown_is_refused(client):
    """Given an icon URL off our site, or an unknown type id, then 404 and nothing is fetched."""
    with patch("app.routers.issuetypes.authed_jira_request", new_callable=AsyncMock, return_value=TYPES), \
         patch("app.icons.authed_jira_stream", new_callable=AsyncMock) as stream:
        evil = await client.get("/api/issuetypes/10001/icon")
        unknown = await client.get("/api/issuetypes/99/icon")
        bad = await client.get("/api/issuetypes/abc/icon")

    assert evil.status_code == 404 and unknown.status_code == 404 and bad.status_code == 422
    stream.assert_not_called()


@pytest.mark.asyncio
async def test_issues_carry_their_type_id(client):
    """Given Jira issues, then each issue's type includes its id (for the icon)."""
    jira = {"issues": [{"id": "1", "key": "P-1", "fields": {"summary": "s", "issuetype": {"id": 10000, "name": "Epic", "iconUrl": ""}}}]}
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock, return_value=jira):
        body = (await client.get("/api/issues")).json()
    assert body["issues"][0]["type"]["id"] == "10000"
