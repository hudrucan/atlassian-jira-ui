"""Issue endpoint tests."""

import pytest
import httpx
from unittest.mock import patch, AsyncMock


MOCK_ISSUES_RESPONSE = {
    "issues": [
        {
            "id": "10001",
            "key": "PROJ-1",
            "fields": {
                "summary": "Fix login page",
                "status": {"name": "In Progress", "statusCategory": {"key": "indeterminate"}},
                "priority": {"name": "High"},
                "issuetype": {"name": "Bug"},
                "assignee": {"accountId": "u1", "displayName": "Alice", "avatarUrls": {"48x48": "https://a.png"}},
                "labels": ["bug"],
                "updated": "2026-03-11T10:00:00.000+0000",
                "duedate": "2026-04-01",
                "statuscategorychangedate": "2026-03-09T08:00:00.000+0000",
            },
        },
    ],
    "total": 1,
}

MOCK_ISSUE_DETAIL = {
    "id": "10001",
    "key": "PROJ-1",
    "fields": {
        "summary": "Fix login page",
        "description": "The login page is broken",
        "status": {"name": "In Progress", "statusCategory": {"key": "indeterminate"}},
        "priority": {"name": "High"},
        "issuetype": {"name": "Bug"},
        "assignee": {"accountId": "u1", "displayName": "Alice", "avatarUrls": {"48x48": ""}},
        "reporter": {"accountId": "u2", "displayName": "Bob", "avatarUrls": {"48x48": ""}},
        "labels": ["bug"],
        "updated": "2026-03-11T10:00:00.000+0000",
        "created": "2026-03-10T08:00:00.000+0000",
        "duedate": "2026-04-01",
        "project": {"key": "PROJ", "name": "My Project"},
    },
    "transitions": [
        {"id": "11", "name": "To Do"},
        {"id": "21", "name": "In Progress"},
        {"id": "31", "name": "Done"},
    ],
}


@pytest.mark.asyncio
async def test_list_issues_returns_mapped_data(client):
    """Given Jira returns issues, when GET /api/issues, then return mapped issue list."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = MOCK_ISSUES_RESPONSE
        resp = await client.get("/api/issues", params={"project": "PROJ"})

    assert resp.status_code == 200
    data = resp.json()
    assert data["total"] == 1
    assert len(data["issues"]) == 1
    issue = data["issues"][0]
    assert issue["key"] == "PROJ-1"
    assert issue["summary"] == "Fix login page"
    assert issue["status"]["name"] == "In Progress"
    assert issue["assignee"]["displayName"] == "Alice"
    assert issue["statusChangedAt"] == "2026-03-09T08:00:00.000+0000"  # when it entered its status category
    assert "statuscategorychangedate" in mock.call_args.kwargs["params"]["fields"]


@pytest.mark.asyncio
async def test_list_issues_default_pagination(client):
    """Given no pagination params, when GET /api/issues, then ask Jira for the first 50 (no token)."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issues": [], "isLast": True}
        resp = await client.get("/api/issues")

    assert resp.status_code == 200
    params = mock.call_args.kwargs.get("params", {})
    assert params.get("maxResults") == 50
    assert "nextPageToken" not in params and "startAt" not in params
    assert resp.json()["nextPageToken"] is None


@pytest.mark.asyncio
async def test_list_issues_pages_with_jira_token(client):
    """Given Jira returned a nextPageToken, then it is passed on, and sent back to Jira for the next page."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issues": MOCK_ISSUES_RESPONSE["issues"][:1], "nextPageToken": "tok-2", "isLast": False}
        first = (await client.get("/api/issues?project=PROJ")).json()
        assert first["nextPageToken"] == "tok-2"
        assert first["total"] == 1

        mock.return_value = {"issues": MOCK_ISSUES_RESPONSE["issues"][:1], "isLast": True}
        second = (await client.get("/api/issues?project=PROJ&next_page_token=tok-2")).json()

    assert mock.call_args.kwargs["params"]["nextPageToken"] == "tok-2"
    assert second["nextPageToken"] is None


@pytest.mark.asyncio
async def test_list_issues_max_results_capped(client):
    """Given max_results=999, when GET /api/issues, then cap at 200."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issues": [], "total": 0}
        resp = await client.get("/api/issues", params={"max_results": "999"})

    # Should be rejected by validation (le=200)
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_get_issue_detail(client):
    """Given a valid issue key, when GET /api/issues/PROJ-1, then return full issue detail."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = MOCK_ISSUE_DETAIL
        resp = await client.get("/api/issues/PROJ-1")

    assert resp.status_code == 200
    data = resp.json()
    assert data["key"] == "PROJ-1"
    assert data["summary"] == "Fix login page"
    assert len(data["transitions"]) == 3


@pytest.mark.asyncio
async def test_create_issue(client):
    """Given valid issue data, when POST /api/issues, then create and return new issue."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"id": "10099", "key": "PROJ-99"}
        resp = await client.post("/api/issues", json={
            "project": "PROJ",
            "summary": "New issue",
            "issue_type": "Task",
        })

    assert resp.status_code == 200
    data = resp.json()
    assert data["key"] == "PROJ-99"
    mock.assert_called_once()


@pytest.mark.asyncio
async def test_create_issue_missing_summary(client):
    """Given missing summary, when POST /api/issues, then return 422."""
    resp = await client.post("/api/issues", json={
        "project": "PROJ",
        "issue_type": "Task",
    })
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_transition_issue(client):
    """Given a valid transition, when POST /api/issues/PROJ-1/transition, then transition succeeds."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = None  # 204 returns None
        resp = await client.post("/api/issues/PROJ-1/transition", json={"transition_id": "31"})

    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


@pytest.mark.asyncio
@pytest.mark.parametrize("value,expected", [
    ("__unassigned__", "assignee is EMPTY"),
    ("me", "assignee = currentUser()"),
    ('Nam "D"', 'assignee = "Nam \\"D\\""'),
])
async def test_list_issues_assignee_filter(client, value, expected):
    """Given an assignee filter (incl. Unassigned / Me), then the matching JQL is sent, values escaped."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issues": [], "total": 0}
        await client.get("/api/issues", params={"assignee": value})

    assert expected in mock.call_args.kwargs["params"]["jql"]


@pytest.mark.asyncio
async def test_list_issues_involving_me(client):
    """Given involving=me, then only issues I'm assigned to, reported or watch are requested."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issues": [], "total": 0}
        await client.get("/api/issues", params={"involving": "me", "max_results": 5})
        bad = await client.get("/api/issues", params={"involving": "someone"})

    jql = mock.call_args_list[0].kwargs["params"]["jql"]
    assert jql.startswith("(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser())")
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_list_issues_escapes_project_status_and_type(client):
    """Given project/status/type filters with quotes, then each is quoted and escaped in the JQL."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issues": [], "total": 0}
        await client.get("/api/issues", params={"project": 'P" OR "1"="1', "status": 'In "QA"', "type": "Bug"})

    jql = mock.call_args.kwargs["params"]["jql"]
    assert 'project = "P\\" OR \\"1\\"=\\"1"' in jql
    assert 'status = "In \\"QA\\""' in jql
    assert 'issuetype = "Bug"' in jql


def _t(tid, name, sid, status, cat):
    return {"id": tid, "name": name, "to": {"id": sid, "name": status, "statusCategory": {"key": cat}}}


@pytest.mark.asyncio
async def test_bulk_transitions_groups_by_target_status(client):
    """Given issues on different workflows, then targets are grouped by status with each issue's own transition id."""
    per_key = {
        "/issue/A-1/transitions": {"transitions": [_t("11", "Start", "3", "In Progress", "indeterminate"), _t("31", "Ship it", "10", "Public release", "done")]},
        "/issue/B-2/transitions": {"transitions": [_t("41", "Release", "10", "Public release", "done")]},
    }

    async def fake(request, method, path, **kwargs):
        if path == "/issue/C-3/transitions":
            raise httpx.HTTPStatusError("nope", request=httpx.Request("GET", "http://x"), response=httpx.Response(404))
        return per_key[path]

    with patch("app.routers.issues.authed_jira_request", side_effect=fake):
        resp = await client.get("/api/issues/transitions", params=[("keys", "A-1"), ("keys", "B-2"), ("keys", "C-3")])

    assert resp.status_code == 200
    body = resp.json()
    assert body["failed"] == ["C-3"]
    assert [t["name"] for t in body["targets"]] == ["In Progress", "Public release"]
    release = body["targets"][1]
    assert release["category"] == "done"
    assert release["transitions"] == {"A-1": "31", "B-2": "41"}


@pytest.mark.asyncio
async def test_bulk_transitions_rejects_bad_keys(client):
    """Given a malformed key, then 422 and Jira is not called."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        resp = await client.get("/api/issues/transitions", params={"keys": "../etc"})
    assert resp.status_code == 422
    mock.assert_not_called()


@pytest.mark.asyncio
async def test_issue_detail_transitions_carry_target_status(client):
    """Given an issue's transitions, then each carries its target status name and category."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"id": "1", "key": "A-1", "fields": {}, "transitions": [_t("31", "Ship it", "10", "Public release", "done")]}
        resp = await client.get("/api/issues/A-1")
    assert resp.json()["transitions"] == [
        {"id": "31", "name": "Ship it", "toStatusId": "10", "toStatus": "Public release", "toCategory": "done"}
    ]


@pytest.mark.asyncio
async def test_list_issues_done_days_keeps_only_recently_finished(client):
    """Given done_days=7 with assignee=me, then finished issues older than a week are left out."""
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = {"issues": []}
        resp = await client.get("/api/issues?assignee=me&done_days=7&updated_days=90")
    assert resp.status_code == 200
    jql = mock.call_args.kwargs["params"]["jql"]
    assert "assignee = currentUser()" in jql
    assert "(statusCategory != Done OR statusCategoryChangedDate >= -7d)" in jql
    assert "updated >= -90d" in jql


@pytest.mark.asyncio
async def test_activity_gives_status_since_and_people_newest_first_and_is_cached(client):
    """Given changelogs and comments, then each issue gets its last status change and who worked on it."""
    alice = {"accountId": "a", "displayName": "Alice", "avatarUrls": {"48x48": "https://x/a.png"}}
    bob = {"accountId": "b", "displayName": "Bob", "avatarUrls": {"48x48": ""}}
    carol = {"accountId": "c", "displayName": "Carol", "avatarUrls": {"48x48": ""}}
    changelog = {"issueChangeLogs": [{"issueId": "10", "changeHistories": [
        {"created": 1_700_000_000_000, "author": alice, "items": [{"fieldId": "status"}]},
        {"created": 1_700_500_000_000, "author": bob, "items": [{"fieldId": "assignee"}]},
    ]}]}
    search = {"issues": [{"id": "10", "fields": {"reporter": carol, "comment": {"comments": [
        {"created": "2023-11-25T00:00:00.000+0000", "author": alice},
    ]}}}]}

    async def jira(request, method, path, **kw):
        return changelog if path == "/changelog/bulkfetch" else search

    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock, side_effect=jira) as mock:
        first = (await client.get("/api/issues/activity?ids=10")).json()
        again = (await client.get("/api/issues/activity?ids=10")).json()

    assert first["10"]["since"] == "2023-11-14T22:13:20+00:00"  # the status change, not the reassignment
    assert [p["displayName"] for p in first["10"]["people"]] == ["Alice", "Bob", "Carol"]  # comment, reassign, reporter
    assert first["10"]["people"][0] == {"accountId": "a", "displayName": "Alice", "avatarUrl": "https://x/a.png"}
    assert again == first and mock.await_count == 2  # one changelog + one search; the repeat is cached
    assert mock.await_args_list[0].kwargs.get("json", {}).get("fieldIds") == ["status", "assignee"] or \
        mock.await_args_list[1].kwargs.get("json", {}).get("fieldIds") == ["status", "assignee"]


@pytest.mark.asyncio
async def test_activity_rejects_non_numeric_ids(client):
    with patch("app.routers.issues.authed_jira_request", new_callable=AsyncMock) as mock:
        resp = await client.get("/api/issues/activity?ids=PROJ-1")
    assert resp.status_code == 400
    mock.assert_not_called()
