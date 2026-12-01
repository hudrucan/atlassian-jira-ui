"""In-memory counters for outgoing Jira/Confluence calls, to see how much traffic the app makes.

Every call through the shared httpx client is recorded by its event hooks. Nothing is persisted;
counters reset when the server restarts. Read them at GET /api/metrics.
"""

import re
import time
from collections import Counter, deque

WINDOW_SECONDS = 3600

_started = time.monotonic()
_totals: Counter[str] = Counter()
_status_totals: Counter[str] = Counter()
# (monotonic time, label, status code, duration in ms) for the last WINDOW_SECONDS.
_recent: deque[tuple[float, str, int, float]] = deque()

# REST v2/v3 (icons are served from /rest/api/2), Agile and Confluence prefixes.
_API_PREFIX = re.compile(r"^(/rest/api/\d+|/rest/agile/1\.0|/wiki/api/v2|/wiki/rest/api)(?=/|$)")
_ISSUE_KEY = re.compile(r"/[A-Z][A-Z0-9_]+-\d+(?=/|$)")
_NUMBER = re.compile(r"/\d+(?=/|$)")
_UUID = re.compile(r"/[0-9a-fA-F-]{36}(?=/|$)")
_PROJECT_KEY = re.compile(r"(/project(?:/search)?/)[A-Z][A-Z0-9_]+(?=/|$)")


def label(method: str, path: str) -> str:
    """'GET /rest/api/3/issue/ABC-1/comment' -> 'GET /issue/{key}/comment' (ids collapsed)."""
    path = path.split("?", 1)[0]
    path = _API_PREFIX.sub(lambda m: "/agile" if "agile" in m.group(0) else "/wiki" if "wiki" in m.group(0) else "", path, count=1)
    path = _ISSUE_KEY.sub("/{key}", path)
    path = _UUID.sub("/{uuid}", path)
    path = _NUMBER.sub("/{id}", path)
    path = _PROJECT_KEY.sub(r"\1{key}", path)
    return f"{method} {path}"


def _prune(now: float) -> None:
    while _recent and now - _recent[0][0] > WINDOW_SECONDS:
        _recent.popleft()


def record(method: str, path: str, status: int, duration_ms: float) -> None:
    now = time.monotonic()
    name = label(method, path)
    _totals[name] += 1
    _status_totals[str(status)] += 1
    _recent.append((now, name, status, duration_ms))
    _prune(now)


def snapshot() -> dict:
    now = time.monotonic()
    _prune(now)
    uptime = now - _started
    last_minute = [r for r in _recent if now - r[0] <= 60]
    last_5 = [r for r in _recent if now - r[0] <= 300]

    by_label: dict[str, dict] = {}
    for _, name, status, ms in _recent:
        row = by_label.setdefault(name, {"calls": 0, "errors": 0, "totalMs": 0.0})
        row["calls"] += 1
        row["errors"] += status >= 400
        row["totalMs"] += ms
    endpoints = sorted(
        (
            {"endpoint": name, "calls": r["calls"], "errors": r["errors"], "avgMs": round(r["totalMs"] / r["calls"])}
            for name, r in by_label.items()
        ),
        key=lambda r: -r["calls"],
    )
    total = sum(_totals.values())
    return {
        "uptimeSeconds": round(uptime),
        "jiraCalls": {
            "lastMinute": len(last_minute),
            "last5Minutes": len(last_5),
            "lastHour": len(_recent),
            "sinceStart": total,
            "perHourSinceStart": round(total / (uptime / 3600), 1) if uptime >= 60 else None,
            "rateLimited": _status_totals.get("429", 0),
            "byStatus": dict(_status_totals),
        },
        "lastHourByEndpoint": endpoints,
        "sinceStartByEndpoint": dict(_totals.most_common()),
    }


def reset() -> None:
    global _started
    _started = time.monotonic()
    _totals.clear()
    _status_totals.clear()
    _recent.clear()
