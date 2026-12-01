"""Outgoing Jira call metrics."""

import httpx
import pytest

from app import metrics
from app.jira_client import _mark_start, _record


@pytest.fixture(autouse=True)
def _reset_metrics():
    metrics.reset()
    yield
    metrics.reset()


def test_label_collapses_ids_and_api_prefixes():
    """Given Jira paths with keys and ids, then they are grouped under one label per endpoint."""
    assert metrics.label("GET", "/rest/api/3/issue/ABC-12/comment?orderBy=-created") == "GET /issue/{key}/comment"
    assert metrics.label("GET", "/rest/agile/1.0/board/42/issue") == "GET /agile/board/{id}/issue"
    assert metrics.label("GET", "/wiki/api/v2/pages/12345") == "GET /wiki/pages/{id}"
    assert metrics.label("GET", "/rest/api/3/project/PROJ/role") == "GET /project/{key}/role"
    assert metrics.label("POST", "/rest/api/3/search/jql") == "POST /search/jql"
    assert (
        metrics.label("GET", "/rest/api/2/universal_avatar/view/type/issuetype/avatar/10307")
        == "GET /universal_avatar/view/type/issuetype/avatar/{id}"
    )


@pytest.mark.asyncio
async def test_client_hooks_record_every_call_with_status():
    """Given calls through a client with the Jira hooks, then each is counted, 429s separately."""
    statuses = iter([200, 429, 200])
    transport = httpx.MockTransport(lambda req: httpx.Response(next(statuses), json={}))
    async with httpx.AsyncClient(
        transport=transport, event_hooks={"request": [_mark_start], "response": [_record]}
    ) as client:
        await client.get("https://x.atlassian.net/rest/api/3/issue/ABC-1")
        await client.get("https://x.atlassian.net/rest/api/3/issue/ABC-2")
        await client.post("https://x.atlassian.net/rest/api/3/search/jql")

    snap = metrics.snapshot()
    assert snap["jiraCalls"]["lastMinute"] == 3
    assert snap["jiraCalls"]["sinceStart"] == 3
    assert snap["jiraCalls"]["rateLimited"] == 1
    assert snap["sinceStartByEndpoint"] == {"GET /issue/{key}": 2, "POST /search/jql": 1}
    top = snap["lastHourByEndpoint"][0]
    assert top["endpoint"] == "GET /issue/{key}" and top["calls"] == 2 and top["errors"] == 1


@pytest.mark.asyncio
async def test_metrics_endpoint_returns_snapshot(client):
    """Given a recorded call, when GET /api/metrics, then it is in the counts."""
    metrics.record("GET", "/rest/api/3/myself", 200, 12.0)
    resp = await client.get("/api/metrics")
    assert resp.status_code == 200
    body = resp.json()
    assert body["jiraCalls"]["sinceStart"] == 1
    assert body["lastHourByEndpoint"][0] == {"endpoint": "GET /myself", "calls": 1, "errors": 0, "avgMs": 12}
