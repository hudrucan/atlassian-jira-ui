"""Project endpoint tests."""

import pytest
from unittest.mock import patch, AsyncMock


MOCK_PROJECTS = [
    {
        "id": "10001",
        "key": "PROJ",
        "name": "My Project",
        "avatarUrls": {"48x48": "https://jira.test/avatar.png"},
        "style": "classic",
        "description": "A test project",
    },
    {
        "id": "10002",
        "key": "DEMO",
        "name": "Demo Project",
        "avatarUrls": {"48x48": "https://jira.test/demo.png"},
        "style": "next-gen",
        "description": "",
    },
]

MOCK_MEMBERS = [
    {
        "accountId": "user-1",
        "displayName": "Alice",
        "avatarUrls": {"48x48": "https://jira.test/alice.png"},
        "active": True,
        "accountType": "atlassian",
    },
    {
        "accountId": "user-2",
        "displayName": "Bob Bot",
        "avatarUrls": {"48x48": ""},
        "active": True,
        "accountType": "app",  # should be filtered out
    },
]


@pytest.mark.asyncio
async def test_list_projects_returns_mapped_data(client):
    """Given Jira returns projects, when GET /api/projects, then return mapped fields including avatarUrl."""
    with patch("app.routers.projects.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = MOCK_PROJECTS
        resp = await client.get("/api/projects")

    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 2
    assert data[0]["key"] == "PROJ"
    assert data[0]["name"] == "My Project"
    assert data[0]["avatarUrl"] == "https://jira.test/avatar.png"
    assert data[1]["key"] == "DEMO"


@pytest.mark.asyncio
async def test_list_projects_empty(client):
    """Given Jira returns no projects, when GET /api/projects, then return empty list."""
    with patch("app.routers.projects.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = []
        resp = await client.get("/api/projects")

    assert resp.status_code == 200
    assert resp.json() == []


@pytest.mark.asyncio
async def test_list_members_filters_non_atlassian(client):
    """Given members include app accounts, when GET /api/projects/PROJ/members, then only atlassian users returned."""
    with patch("app.routers.projects.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = MOCK_MEMBERS
        resp = await client.get("/api/projects/PROJ/members")

    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 1
    assert data[0]["displayName"] == "Alice"
    assert data[0]["accountId"] == "user-1"


@pytest.mark.asyncio
async def test_list_members_empty_project(client):
    """Given project has no members, when GET /api/projects/EMPTY/members, then return empty list."""
    with patch("app.routers.projects.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = []
        resp = await client.get("/api/projects/EMPTY/members")

    assert resp.status_code == 200
    assert resp.json() == []


@pytest.mark.asyncio
async def test_search_projects_uses_jira_search(client):
    """Given a query, when GET /api/projects/search, then Jira's paged project search is used."""
    with patch("app.routers.projects.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"values": [{"id": "1", "key": "BAH", "name": "Bahamut", "avatarUrls": {"48x48": "a"}}]}
        resp = await client.get("/api/projects/search", params={"query": "bah"})

    assert resp.status_code == 200
    assert resp.json() == [{"id": "1", "key": "BAH", "name": "Bahamut", "avatarUrl": "a"}]
    assert mock.call_args.args[1:] == ("GET", "/project/search")
    assert mock.call_args.kwargs["params"] == {"query": "bah", "maxResults": 20, "orderBy": "name"}


@pytest.mark.asyncio
async def test_recent_projects(client):
    """Given Jira recent projects, when GET /api/projects/recent, then they are returned in order."""
    with patch("app.routers.projects.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = [{"id": "2", "key": "ROAD", "name": "Roadmap"}, {"id": "1", "key": "BAH", "name": "Bahamut"}]
        resp = await client.get("/api/projects/recent")

    assert [p["key"] for p in resp.json()] == ["ROAD", "BAH"]
    assert mock.call_args.args[1:] == ("GET", "/project/recent")


@pytest.mark.asyncio
async def test_members_search_by_name_is_server_side(client):
    """Given a query, then Jira's assignable search gets it (not just the first page of users)."""
    from unittest.mock import AsyncMock, patch

    users = [{"accountId": "a1", "displayName": "Huy Nguyen", "avatarUrls": {}, "active": True, "accountType": "atlassian"}]
    with patch("app.routers.projects.authed_jira_request", AsyncMock(return_value=users)) as jira:
        body = (await client.get("/api/projects/BAH/members?query=Huy&max_results=20")).json()
    params = jira.call_args.kwargs["params"]
    assert params == {"project": "BAH", "maxResults": 20, "query": "Huy"}
    assert body[0]["displayName"] == "Huy Nguyen"


@pytest.mark.asyncio
async def test_issue_types_come_from_the_project_scheme(client):
    """Given a project's create metadata, then its issue types are listed and sub-task types left out."""
    with patch("app.routers.projects.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issueTypes": [
            {"id": "1", "name": "Epic", "subtask": False, "iconUrl": "e"},
            {"id": "2", "name": "Initiative", "subtask": False, "iconUrl": "i"},
            {"id": "3", "name": "Sub-task", "subtask": True, "iconUrl": "s"},
        ]}
        resp = await client.get("/api/projects/BAH/issue-types")
        bad = await client.get("/api/projects/bah;x/issue-types")

    assert resp.status_code == 200
    assert resp.json() == [{"id": "1", "name": "Epic", "iconUrl": "e"}, {"id": "2", "name": "Initiative", "iconUrl": "i"}]
    assert mock.call_args.args[2] == "/issue/createmeta/BAH/issuetypes"
    assert bad.status_code == 422
