"""Fan-out of live notification messages to open tabs (SSE) — and, later, push.

Each open stream gets its own queue. Nothing here talks to Jira.
"""

import asyncio
from typing import Any

QUEUE_SIZE = 50

_listeners: set[asyncio.Queue] = set()
# Set when someone starts listening, so an idle watcher wakes up at once.
listener_added = asyncio.Event()


def subscribe() -> asyncio.Queue:
    queue: asyncio.Queue = asyncio.Queue(maxsize=QUEUE_SIZE)
    _listeners.add(queue)
    listener_added.set()
    return queue


def unsubscribe(queue: asyncio.Queue) -> None:
    _listeners.discard(queue)


def listener_count() -> int:
    return len(_listeners)


def broadcast(kind: str, data: Any) -> None:
    for queue in list(_listeners):
        try:
            queue.put_nowait((kind, data))
        except asyncio.QueueFull:
            pass  # a stalled tab misses this one; it refetches on its next message or reconnect
