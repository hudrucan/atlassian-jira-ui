"""Priority icon proxy."""

import pytest
from unittest.mock import AsyncMock, patch

import httpx

PRIORITIES = [
    {"id": "1", "name": "Highest", "iconUrl": "https://test.atlassian.net/images/icons/priorities/highest_new.svg"},
    {"id": "9", "name": "Evil", "iconUrl": "https://evil.example.com/x.svg"},
]


@pytest.mark.asyncio
async def test_icon_is_proxied_from_own_site_with_safe_headers(client):
    """Given a priority with a site icon, then its bytes come back as an image with a sandbox CSP."""
    upstream = httpx.Response(200, headers={"content-type": "image/svg+xml"}, content=b"<svg/>")
    with patch("app.routers.priorities.authed_jira_request", new_callable=AsyncMock, return_value=PRIORITIES), \
         patch("app.routers.priorities.authed_jira_stream", new_callable=AsyncMock, return_value=upstream) as stream:
        resp = await client.get("/api/priorities/1/icon")

    assert resp.status_code == 200
    assert resp.content == b"<svg/>"
    assert resp.headers["content-type"].startswith("image/svg+xml")
    assert "sandbox" in resp.headers["content-security-policy"]
    assert stream.call_args.args[1] == "/images/icons/priorities/highest_new.svg"


@pytest.mark.asyncio
async def test_icon_from_another_host_or_unknown_id_is_refused(client):
    """Given an icon URL off our site, or an unknown priority, then 404 and nothing is fetched."""
    with patch("app.routers.priorities.authed_jira_request", new_callable=AsyncMock, return_value=PRIORITIES), \
         patch("app.routers.priorities.authed_jira_stream", new_callable=AsyncMock) as stream:
        evil = await client.get("/api/priorities/9/icon")
        unknown = await client.get("/api/priorities/42/icon")

    assert evil.status_code == 404 and unknown.status_code == 404
    stream.assert_not_called()


@pytest.mark.asyncio
async def test_non_image_upstream_is_refused(client):
    """Given the site returns HTML (e.g. a login page), then 404 rather than passing it through."""
    upstream = httpx.Response(200, headers={"content-type": "text/html"}, content=b"<html>")
    with patch("app.routers.priorities.authed_jira_request", new_callable=AsyncMock, return_value=PRIORITIES), \
         patch("app.routers.priorities.authed_jira_stream", new_callable=AsyncMock, return_value=upstream):
        resp = await client.get("/api/priorities/1/icon")
    assert resp.status_code == 404
