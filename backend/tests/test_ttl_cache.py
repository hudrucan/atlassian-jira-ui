"""TTL cache for rarely changing Jira data."""

import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from app import ttl_cache


@pytest.mark.asyncio
async def test_second_call_within_ttl_is_served_from_cache():
    """Given a cached value, when asked again within the TTL, then Jira is not called again."""
    load = AsyncMock(return_value={"v": 1})
    assert await ttl_cache.cached("k", 60, load) == {"v": 1}
    assert await ttl_cache.cached("k", 60, load) == {"v": 1}
    assert load.await_count == 1


@pytest.mark.asyncio
async def test_concurrent_misses_share_one_call():
    """Given two requests for the same missing key at once, then only one load runs."""
    calls = 0

    async def load():
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.01)
        return calls

    assert await asyncio.gather(ttl_cache.cached("k", 60, load), ttl_cache.cached("k", 60, load)) == [1, 1]
    assert calls == 1


@pytest.mark.asyncio
async def test_failures_are_not_cached():
    """Given a load that fails, then the next call tries again."""
    load = AsyncMock(side_effect=[RuntimeError("boom"), "ok"])
    with pytest.raises(RuntimeError):
        await ttl_cache.cached("k", 60, load)
    assert await ttl_cache.cached("k", 60, load) == "ok"


@pytest.mark.asyncio
async def test_board_setup_is_cached_between_board_loads(client):
    """Given the board was loaded once, when loaded again, then only its issues are fetched from Jira."""
    responses = {
        "/board/7": {"id": 7, "type": "kanban"},
        "/board/7/configuration": {"columnConfig": {"columns": [{"name": "To Do", "statuses": [{"id": "1"}]}]}},
        "/board/7/issue": {"issues": [], "total": 0},
    }
    with patch("app.routers.boards.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.side_effect = lambda req, method, path, **kw: responses[path]
        assert (await client.get("/api/boards/7/issues")).status_code == 200
        assert (await client.get("/api/boards/7/issues")).status_code == 200
    paths = [c.args[2] for c in mock.call_args_list]
    assert paths.count("/board/7") == 1
    assert paths.count("/board/7/configuration") == 1
    assert paths.count("/board/7/issue") == 2


@pytest.mark.asyncio
async def test_project_list_is_cached(client):
    """Given projects were listed once, when listed again, then Jira is called once."""
    with patch("app.routers.projects.authed_jira_request", new_callable=AsyncMock) as mock:
        mock.return_value = [{"id": "1", "key": "P", "name": "P", "avatarUrls": {}}]
        await client.get("/api/projects")
        await client.get("/api/projects")
    assert mock.await_count == 1
