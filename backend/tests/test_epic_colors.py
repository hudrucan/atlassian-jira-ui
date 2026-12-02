from unittest.mock import AsyncMock, patch

import pytest

from app import epic_colors

FIELDS = [{"id": "summary", "name": "Summary", "schema": {}},
          {"id": "customfield_10017", "name": "Issue color", "schema": {"custom": epic_colors.COLOR_FIELD_TYPE}}]


def fake_jira(colors: dict):
    calls = []

    async def fake(request, method, path, *, base=None, params=None, json=None):
        calls.append((path, params))
        if path == "/field":
            return FIELDS
        return {"issues": [{"key": k, "fields": {"customfield_10017": v}} for k, v in colors.items()
                           if k in params["jql"]]}

    return AsyncMock(side_effect=fake), calls


def issue(key: str, parent: str | None):
    return {"key": key, "parent": {"key": parent, "summary": "E"} if parent else None}


@pytest.mark.asyncio
async def test_parents_get_their_jira_colour_in_one_search_then_from_cache():
    """Given issues under two epics, then each parent gets its colour from one search; a second
    board load asks nothing, and an epic without a colour gets None."""
    mock, calls = fake_jira({"BAH-1": "purple", "BAH-2": None})
    issues = [issue("A-1", "BAH-1"), issue("A-2", "BAH-1"), issue("A-3", "BAH-2"), issue("A-4", None)]
    with patch("app.epic_colors.authed_jira_request", mock):
        await epic_colors.attach_parent_colors(None, issues)
        assert [i["parent"] and i["parent"]["color"] for i in issues] == ["purple", "purple", None, None]
        searches = [p for path, p in calls if path == "/search/jql"]
        assert len(searches) == 1 and searches[0]["fields"] == "customfield_10017"
        assert "key in (BAH-1,BAH-2)" in searches[0]["jql"]

        again = [issue("A-1", "BAH-1")]
        await epic_colors.attach_parent_colors(None, again)
        assert again[0]["parent"]["color"] == "purple"
    assert len([1 for path, _ in calls if path == "/search/jql"]) == 1  # cached
    assert len([1 for path, _ in calls if path == "/field"]) == 1


@pytest.mark.asyncio
async def test_odd_keys_never_reach_the_jql_and_failures_mean_no_colour():
    """Given a parent key that isn't an issue key, it's left out; if Jira fails, parents just have no colour."""
    import httpx
    err = httpx.HTTPStatusError("nope", request=httpx.Request("GET", "http://x"), response=httpx.Response(500))
    issues = [issue("A-1", "BAH-1) OR (x"), issue("A-2", "BAH-3")]
    with patch("app.epic_colors.authed_jira_request", AsyncMock(side_effect=err)):
        await epic_colors.attach_parent_colors(None, issues)
    assert issues[0]["parent"].get("color") is None and issues[1]["parent"].get("color") is None
