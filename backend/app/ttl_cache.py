"""Tiny in-process TTL cache for Jira data that rarely changes (board setup, project list).

Single user, single process: a dict is enough. Concurrent misses for the same key share one
Jira call instead of each making their own.
"""

import asyncio
import time
from collections.abc import Awaitable, Callable
from typing import Any

_entries: dict[str, tuple[float, Any]] = {}
_pending: dict[str, asyncio.Future] = {}


async def cached(key: str, ttl: float, load: Callable[[], Awaitable[Any]]) -> Any:
    hit = _entries.get(key)
    if hit and time.monotonic() - hit[0] < ttl:
        return hit[1]
    if key in _pending:
        return await asyncio.shield(_pending[key])
    future: asyncio.Future = asyncio.get_running_loop().create_future()
    _pending[key] = future
    try:
        value = await load()
    except BaseException as e:
        future.set_exception(e)
        future.exception()  # mark retrieved: nobody may be waiting
        raise
    else:
        _entries[key] = (time.monotonic(), value)
        future.set_result(value)
        return value
    finally:
        _pending.pop(key, None)


def invalidate(prefix: str = "") -> None:
    for key in [k for k in _entries if k.startswith(prefix)]:
        del _entries[key]
