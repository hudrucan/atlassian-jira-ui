"""Search endpoint tests."""

import pytest
from unittest.mock import patch, AsyncMock


@pytest.mark.asyncio
async def test_quick_search_with_project_filter(client):
    """Given a project filter, when GET /api/search/quick?q=login&project=PROJ, then JQL includes project clause."""
    with patch("app.routers.search.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issues": [], "total": 0}
        resp = await client.get("/api/search/quick", params={"q": "login", "project": "PROJ"})

    assert resp.status_code == 200
    # Verify jira_request was called with JQL containing project filter
    call_args = mock.call_args
    jql = call_args.kwargs.get("params", {}).get("jql", "")
    assert 'project = "PROJ"' in jql
    assert 'text ~ "login"' in jql


@pytest.mark.asyncio
async def test_quick_search_without_project(client):
    """Given no project filter, when GET /api/search/quick?q=test, then JQL has no project clause."""
    with patch("app.routers.search.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issues": [], "total": 0}
        resp = await client.get("/api/search/quick", params={"q": "test"})

    assert resp.status_code == 200
    call_args = mock.call_args
    jql = call_args.kwargs.get("params", {}).get("jql", "")
    assert "project" not in jql
    assert 'text ~ "test"' in jql


@pytest.mark.asyncio
async def test_quick_search_escapes_quotes(client):
    """Given a query or project containing quotes, then they are escaped instead of breaking out of the JQL string."""
    with patch("app.routers.search.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issues": []}
        await client.get("/api/search/quick", params={"q": 'a" OR project = X', "project": 'P" OR "1"="1'})

    jql = mock.call_args.kwargs["params"]["jql"]
    assert jql.startswith('project = "P\\" OR \\"1\\"=\\"1" AND text ~ "a\\" OR project = X"')
