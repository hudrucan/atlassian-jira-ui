"""Real board columns, children, links and transition targets."""

import pytest
from unittest.mock import patch, AsyncMock

from app.routers.issues import jql_str


def _issue(key, status_id, cat="indeterminate", parent=None):
    fields = {
        "summary": key,
        "status": {"id": status_id, "name": f"S{status_id}", "statusCategory": {"key": cat}},
        "issuetype": {"name": "Story"},
    }
    if parent:
        fields["parent"] = {"key": parent, "fields": {"summary": "Epic", "status": {"name": "In Progress", "statusCategory": {"key": "indeterminate"}}, "issuetype": {"name": "Epic"}}}
    return {"id": key, "key": key, "fields": fields}


CONFIG = {
    "columnConfig": {"columns": [
        {"name": "Backlog", "statuses": [{"id": "1"}]},
        {"name": "Ready", "statuses": [{"id": "2"}]},
        {"name": "Empty", "statuses": []},
        {"name": "Done", "statuses": [{"id": "9"}]},
    ]},
    "subQuery": {"query": "fixVersion is EMPTY"},
}


def _board_mock(board_type="kanban", pages=None):
    pages = pages or [{"issues": [_issue("A-1", "2", parent="E-1"), _issue("A-2", "9", "done")], "total": 2}]
    calls = iter(pages)

    async def fake(request, method, path, **kw):
        if path.endswith("/configuration"):
            return CONFIG
        if path.endswith("/issue"):
            return next(calls)
        return {"id": 7, "name": "Team board", "type": board_type}

    return AsyncMock(side_effect=fake)


@pytest.mark.asyncio
async def test_board_issues_use_real_columns_and_hide_backlog(client):
    """Given a kanban board with a Backlog column, then it is hidden, empty columns dropped, and JQL scoped."""
    mock = _board_mock()
    with patch("app.routers.boards.authed_jira_request", mock):
        resp = await client.get("/api/boards/7/issues", params={"status": 'Ready "x"', "assignee": "me"})

    data = resp.json()
    assert [c["name"] for c in data["columns"]] == ["Ready", "Done"]
    assert data["hasBacklog"] is True
    assert data["issues"][0]["status"]["id"] == "2"
    assert data["issues"][0]["parent"]["key"] == "E-1"
    jql = [c for c in mock.call_args_list if c.args[2].endswith("/issue")][0].kwargs["params"]["jql"]
    assert "(fixVersion is EMPTY)" in jql
    assert "status not in (1)" in jql
    assert "statusCategoryChangedDate >= -14d" in jql
    assert 'status = "Ready \\"x\\""' in jql
    assert "assignee = currentUser()" in jql


@pytest.mark.asyncio
async def test_board_issues_backlog_and_done_window_optional(client):
    """Given include_backlog and done_days=0, then Backlog is a column and old Done issues are not filtered."""
    mock = _board_mock()
    with patch("app.routers.boards.authed_jira_request", mock):
        resp = await client.get("/api/boards/7/issues", params={"include_backlog": "true", "done_days": 0})

    data = resp.json()
    assert data["columns"][0] == {"name": "Backlog", "statusIds": ["1"], "isBacklog": True}
    jql = [c for c in mock.call_args_list if c.args[2].endswith("/issue")][0].kwargs["params"]["jql"]
    assert "status not in" not in jql and "statusCategoryChangedDate" not in jql


@pytest.mark.asyncio
async def test_scrum_board_limits_to_open_sprints(client):
    mock = _board_mock(board_type="scrum")
    with patch("app.routers.boards.authed_jira_request", mock):
        await client.get("/api/boards/7/issues")
    jql = [c for c in mock.call_args_list if c.args[2].endswith("/issue")][0].kwargs["params"]["jql"]
    assert "sprint in openSprints()" in jql


@pytest.mark.asyncio
async def test_board_issues_paginate(client):
    """Given more issues than one page, then pages are fetched until total."""
    pages = [
        {"issues": [_issue(f"A-{i}", "2") for i in range(100)], "total": 150},
        {"issues": [_issue(f"B-{i}", "2") for i in range(50)], "total": 150},
    ]
    mock = _board_mock(pages=pages)
    with patch("app.routers.boards.authed_jira_request", mock):
        data = (await client.get("/api/boards/7/issues")).json()

    assert len(data["issues"]) == 150 and data["truncated"] is False
    starts = [c.kwargs["params"]["startAt"] for c in mock.call_args_list if c.args[2].endswith("/issue")]
    assert starts == [0, 100]


@pytest.mark.asyncio
async def test_children_with_progress(client):
    """Given an epic, then children come from a parent JQL query with a progress summary."""
    page = {"issues": [_issue("A-1", "2", "new"), _issue("A-2", "9", "done"), _issue("A-3", "9", "done")], "isLast": True}
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock, return_value=page) as mock:
        data = (await client.get("/api/issues/EPIC-1/children")).json()

    assert mock.call_args.kwargs["params"]["jql"] == 'parent = "EPIC-1" ORDER BY Rank ASC'
    assert [i["key"] for i in data["issues"]] == ["A-1", "A-2", "A-3"]
    assert data["progress"] == {"new": 1, "indeterminate": 0, "done": 2}
    assert data["truncated"] is False


@pytest.mark.asyncio
async def test_children_rejects_bad_key(client):
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        resp = await client.get('/api/issues/A" OR 1=1/children')
    assert resp.status_code in (404, 422)
    mock.assert_not_called()


@pytest.mark.asyncio
async def test_issue_detail_has_parent_links_and_transition_targets(client):
    jira = _issue("A-1", "2", parent="E-1")
    jira["fields"]["issuelinks"] = [
        {"id": "1", "type": {"name": "Blocks", "inward": "is blocked by", "outward": "blocks"}, "outwardIssue": _issue("B-1", "2")},
        {"id": "2", "type": {"name": "Blocks", "inward": "is blocked by", "outward": "blocks"}, "inwardIssue": _issue("C-1", "9", "done")},
    ]
    jira["transitions"] = [{"id": "11", "name": "Start", "to": {"id": "3"}}]
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock, return_value=jira):
        data = (await client.get("/api/issues/A-1")).json()

    assert data["parent"]["key"] == "E-1" and data["parent"]["type"]["name"] == "Epic"
    assert [(l["relation"], l["issue"]["key"]) for l in data["links"]] == [("blocks", "B-1"), ("is blocked by", "C-1")]
    assert data["transitions"] == [{"id": "11", "name": "Start", "toStatusId": "3", "toStatus": "", "toCategory": ""}]


def test_jql_str_escapes_quotes_and_backslashes():
    assert jql_str('a"b\\c') == '"a\\"b\\\\c"'
