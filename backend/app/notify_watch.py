"""Background watcher: notices new Jira activity on my issues and tells open tabs at once.

Runs only while someone listens: an open tab's stream, or a device subscribed to push. Each tick is one light Jira search for the
most recently updated issue involving me; only when that moves does it build the events (the same
code as the bell's feed) and broadcast the new ones. Outside working hours it ticks less often.
"""

import asyncio
import logging
import time
from datetime import datetime, timedelta, timezone

from . import confluence_activity, notify_hub
from .deps import authed_jira_request
from .routers import notifications, push

logger = logging.getLogger(__name__)

TICK_SECONDS = 30
CONFLUENCE_EVERY = 2  # Confluence is checked every other tick (60s in working hours)
QUIET_TICK_SECONDS = 30
CONFLUENCE_EVERY = 2  # Confluence is checked every other tick (60s in working hours)0
WORK_HOURS = range(8, 20)  # local time, Monday–Friday
MAX_SEEN = 2000
MAX_BACKOFF_SECONDS = 600


def tick_seconds(now: datetime | None = None) -> int:
    now = now or datetime.now()
    working = now.weekday() < 5 and now.hour in WORK_HOURS
    return TICK_SECONDS if working else QUIET_TICK_SECONDS


class Watcher:
    def __init__(self) -> None:
        self.last_updated: str | None = None  # newest `updated` seen on issues involving me
        self.last_confluence: str | None = None  # newest change in my Confluence scope
        self.ticks = 0
        self.checked_at: datetime | None = None
        self.seen: dict[str, float] = {}  # event id -> when first seen
        self.failures = 0

    async def _newest_update(self) -> str | None:
        data = await authed_jira_request(
            None,  # type: ignore[arg-type]
            "GET",
            "/search/jql",
            params={
                "jql": f"{notifications.INVOLVING_ME} AND updated >= -1d ORDER BY updated DESC",
                "maxResults": 1,
                "fields": "updated",
            },
        )
        issues = (data or {}).get("issues") or []
        return ((issues[0].get("fields") or {}).get("updated")) if issues else None

    def _remember(self, ids: list[str]) -> None:
        now = time.monotonic()
        for i in ids:
            self.seen.setdefault(i, now)
        if len(self.seen) > MAX_SEEN:
            for i, _ in sorted(self.seen.items(), key=lambda kv: kv[1])[: len(self.seen) - MAX_SEEN]:
                del self.seen[i]

    async def check(self) -> list[dict]:
        """One tick. Returns the new events (also broadcast); [] when nothing changed."""
        now = datetime.now(timezone.utc)
        first = self.checked_at is None
        newest = await self._newest_update()
        changed = newest is not None and newest != self.last_updated
        if first or self.ticks % CONFLUENCE_EVERY == 0:
            try:
                conf = await confluence_activity.newest_update()
            except Exception as e:  # Confluence trouble must not stop Jira notifications
                logger.info("Confluence check skipped: %s", e)
                conf = self.last_confluence
            changed = changed or (conf is not None and conf != self.last_confluence)
            self.last_confluence = conf
        self.ticks += 1
        since = (self.checked_at or now) - timedelta(minutes=2)  # overlap: search indexes lag a little
        self.checked_at, self.last_updated = now, newest
        if first or not changed:
            if first:
                # Baseline: what already exists is not "new".
                _, events = await self._events(now - timedelta(minutes=3), now)
                self._remember([e["id"] for e in events])
            return []

        _, events = await self._events(since, now)
        fresh = [e for e in events if e["id"] not in self.seen]
        self._remember([e["id"] for e in events])
        # The bell's newest page is stale now, whether or not the change produced events for me.
        notifications.invalidate_newest_page()
        if fresh:
            notify_hub.broadcast("notifications", {"events": fresh})
            try:
                await push.push_events(fresh, notifications.get_read_state())
            except Exception as e:  # a push service hiccup must not stall the watcher
                logger.warning("Push failed: %s", e)
        return fresh

    async def _events(self, start: datetime, now: datetime) -> tuple[datetime, list[dict]]:
        me = await notifications._account_id(None)  # type: ignore[arg-type]
        return await notifications.window_events_all(None, me, start, now + timedelta(minutes=1), 50)  # type: ignore[arg-type]

    async def run(self) -> None:
        while True:
            if notify_hub.listener_count() == 0 and not push.has_subscriptions():
                notify_hub.wake.clear()
                self.checked_at = None  # re-baseline after an idle period
                await notify_hub.wake.wait()
                continue
            try:
                await self.check()
                self.failures = 0
                delay = tick_seconds()
            except asyncio.CancelledError:
                raise
            except Exception as e:  # Jira down, token revoked, network: back off, keep running
                self.failures += 1
                delay = min(MAX_BACKOFF_SECONDS, tick_seconds() * 2 ** self.failures)
                logger.warning("Notification watcher check failed (%s); retrying in %ss", e, delay)
            await asyncio.sleep(delay)


watcher = Watcher()
_task: asyncio.Task | None = None


def start() -> None:
    global _task
    if _task is None or _task.done():
        _task = asyncio.create_task(watcher.run(), name="notification-watcher")


async def stop() -> None:
    global _task
    if _task:
        _task.cancel()
        try:
            await _task
        except asyncio.CancelledError:
            pass
        _task = None
