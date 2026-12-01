"""Background watcher: light check each tick, events only when something changed."""

from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import pytest

from app import notify_hub
from app.notify_watch import QUIET_TICK_SECONDS, TICK_SECONDS, Watcher, tick_seconds
from app.routers import notifications


def _jira_time(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%S.000+0000")


def _issue_with_comment(comment_id: str, when: datetime) -> dict:
    return {
        "id": "100", "key": "PROJ-1",
        "fields": {
            "summary": "Login", "status": {"name": "To Do", "statusCategory": {"key": "new"}},
            "issuetype": {"name": "Bug"}, "assignee": {"accountId": "me"},
            "updated": _jira_time(when), "created": "2020-01-01T00:00:00.000+0000",
            "creator": {"accountId": "me"},
            "comment": {"total": 1, "comments": [{
                "id": comment_id, "created": _jira_time(when),
                "author": {"accountId": "alice", "displayName": "Alice"},
                "body": {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Please check"}]}]},
            }]},
        },
        "changelog": {"histories": []},
    }


class FakeJira:
    """Answers the watcher's light check and the feed's search."""

    def __init__(self):
        self.newest = "2026-01-01T00:00:00.000+0000"
        self.issues: list[dict] = []
        self.heavy_calls = 0

    async def light(self, request, method, path, **kw):
        return {"issues": [{"fields": {"updated": self.newest}}]}

    async def feed(self, request, method, path, **kw):
        if path == "/myself":
            return {"accountId": "me"}
        self.heavy_calls += 1
        return {"issues": self.issues}


@pytest.fixture
def jira():
    fake = FakeJira()
    notifications._me.clear()
    with patch("app.notify_watch.authed_jira_request", side_effect=fake.light), \
         patch("app.routers.notifications.authed_jira_request", side_effect=fake.feed):
        yield fake
    notifications._me.clear()


@pytest.fixture
def listener():
    queue = notify_hub.subscribe()
    yield queue
    notify_hub.unsubscribe(queue)


@pytest.mark.asyncio
async def test_first_tick_is_a_baseline_and_quiet_ticks_stay_light(jira, listener):
    """Given nothing changes after the first tick, then no events and no heavy Jira calls."""
    jira.issues = [_issue_with_comment("1", datetime.now(timezone.utc))]
    w = Watcher()
    assert await w.check() == []  # baseline: existing activity is not "new"
    baseline_calls = jira.heavy_calls
    assert await w.check() == []
    assert await w.check() == []
    assert jira.heavy_calls == baseline_calls
    assert listener.empty()


@pytest.mark.asyncio
async def test_new_comment_is_broadcast_once(jira, listener):
    """Given a new comment by someone else after the baseline, then it is broadcast once."""
    w = Watcher()
    await w.check()
    now = datetime.now(timezone.utc)
    jira.issues = [_issue_with_comment("2", now)]
    jira.newest = _jira_time(now)

    fresh = await w.check()
    assert [e["id"] for e in fresh] == ["c:100:2"]
    kind, data = listener.get_nowait()
    assert kind == "notifications" and data["events"][0]["excerpt"] == "Please check"

    # The issue updates again (e.g. my own edit): the same comment isn't announced twice.
    jira.newest = _jira_time(datetime.now(timezone.utc))
    assert await w.check() == []
    assert listener.empty()


@pytest.mark.asyncio
async def test_change_drops_the_cached_newest_bell_page(jira):
    """Given the watcher saw a change, then the bell's cached newest page is dropped."""
    w = Watcher()
    await w.check()
    notifications._cache[("", 14, 48)] = (0.0, {"events": []})
    jira.newest = _jira_time(datetime.now(timezone.utc))
    await w.check()
    assert ("", 14, 48) not in notifications._cache


def test_ticks_slow_down_outside_working_hours():
    """Given a weekday morning vs. a night or a Sunday, then the tick is 30s vs. 5 min."""
    assert tick_seconds(datetime(2026, 12, 1, 10, 0)) == TICK_SECONDS      # Tuesday 10:00
    assert tick_seconds(datetime(2026, 12, 1, 22, 0)) == QUIET_TICK_SECONDS  # Tuesday 22:00
    assert tick_seconds(datetime(2026, 12, 6, 10, 0)) == QUIET_TICK_SECONDS  # Sunday
    assert (TICK_SECONDS, QUIET_TICK_SECONDS) == (30, 300)  # off hours poll Jira 10× less


@pytest.mark.asyncio
async def test_marking_read_tells_other_devices(client, listener):
    """Given an open stream, when an event is marked read, then the new read state is broadcast."""
    await client.post("/api/notifications/read", json={"ids": ["c:1:2"]})
    kind, data = listener.get_nowait()
    assert kind == "read" and data["ids"] == ["c:1:2"]


@pytest.mark.asyncio
async def test_confluence_change_is_noticed_and_broadcast(jira, listener):
    """Given a new Confluence mention after the baseline, then the watcher broadcasts it."""
    newest = iter(["t1#1", "t2#2"])  # checked on ticks 1 and 3 only
    mention = {"id": "cf:c:C1", "source": "confluence", "type": "mention", "direct": True, "epochMs": 0,
               "timestamp": datetime.now(timezone.utc).isoformat(), "actor": {"displayName": "Alice"},
               "page": {"id": "P1", "title": "Design notes"}, "commentId": "C1", "excerpt": "please check"}
    windows = iter([[], [mention]])

    async def conf_window(me, start, end):
        events = next(windows)
        for e in events:
            e["epochMs"] = int(end.timestamp() * 1000) - 60_000
        return start, events

    with patch("app.confluence_activity.newest_update", new_callable=AsyncMock, side_effect=lambda: next(newest)), \
         patch("app.confluence_activity.window_events", new_callable=AsyncMock, side_effect=conf_window):
        w = Watcher()
        await w.check()                       # baseline (Confluence checked)
        assert await w.check() == []          # odd tick: Confluence not checked, Jira unchanged
        fresh = await w.check()               # Confluence moved
    assert [e["id"] for e in fresh] == ["cf:c:C1"]
    kind, data = listener.get_nowait()
    assert kind == "notifications" and data["events"][0]["page"]["title"] == "Design notes"
