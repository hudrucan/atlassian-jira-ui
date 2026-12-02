"""Epic (parent) colours, as set in Jira's "Issue color" field.

Issue searches return a parent's key and summary but not its colour, so the board asks for the
colours of all its parents in one search and remembers them for a while (they rarely change).
The field's id differs per site; it's found by its type once a day. Fails soft: no colours.
"""

import logging
import re
import time

import httpx
from fastapi import HTTPException, Request

from . import ttl_cache
from .deps import authed_jira_request

logger = logging.getLogger(__name__)

COLOR_FIELD_TYPE = "com.pyxis.greenhopper.jira:jsw-issue-color"
FIELD_TTL = 24 * 3600
COLOR_TTL = 10 * 60
MAX_KEYS = 100  # one search page

ISSUE_KEY = re.compile(r"^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$")  # only real keys reach the JQL

_colors: dict[str, tuple[float, str | None]] = {}  # epic key -> (when fetched, colour name or None)


def clear() -> None:
    _colors.clear()


async def _color_field(request: Request) -> str | None:
    async def load():
        fields = await authed_jira_request(request, "GET", "/field") or []
        hit = next((f for f in fields if (f.get("schema") or {}).get("custom") == COLOR_FIELD_TYPE), None)
        hit = hit or next((f for f in fields if (f.get("name") or "").lower() == "issue color"), None)
        return hit.get("id") if hit else None

    return await ttl_cache.cached("epic-color-field", FIELD_TTL, load)


async def colors_for(request: Request, keys: set[str]) -> dict[str, str | None]:
    """Colour name (e.g. "purple", "dark_teal") per epic key; None when unset or unknown."""
    now = time.monotonic()
    missing = sorted(k for k in keys if k not in _colors or now - _colors[k][0] >= COLOR_TTL)[:MAX_KEYS]
    if missing:
        try:
            field = await _color_field(request)
            if field:
                data = await authed_jira_request(request, "GET", "/search/jql", params={
                    "jql": f"key in ({','.join(missing)})", "fields": field, "maxResults": len(missing),
                })
                found = {i["key"]: (i.get("fields") or {}).get(field) for i in (data or {}).get("issues", [])}
                for k in missing:
                    value = found.get(k)
                    _colors[k] = (now, value if isinstance(value, str) else None)
        except (httpx.HTTPError, HTTPException) as e:
            logger.info("epic colours unavailable: %s", e)
    return {k: _colors[k][1] for k in keys if k in _colors}


async def attach_parent_colors(request: Request, issues: list[dict]) -> None:
    """Set `parent.color` on formatted issues (in place)."""
    keys = {i["parent"]["key"] for i in issues if i.get("parent") and ISSUE_KEY.match(i["parent"]["key"])}
    if not keys:
        return
    colors = await colors_for(request, keys)
    for i in issues:
        if i.get("parent"):
            i["parent"]["color"] = colors.get(i["parent"]["key"])
