"""Priority endpoints."""

import time

from fastapi import APIRouter, HTTPException, Path, Request

from ..deps import authed_jira_request
from ..icons import proxy_icon

router = APIRouter(prefix="/api/priorities", tags=["priorities"])

_LIST_TTL = 600
_list_cache: tuple[float, list[dict]] | None = None


async def _priorities(request: Request) -> list[dict]:
    global _list_cache
    if _list_cache and time.monotonic() - _list_cache[0] < _LIST_TTL:
        return _list_cache[1]
    data = await authed_jira_request(request, "GET", "/priority")
    items = [{"id": str(p["id"]), "name": p["name"], "iconUrl": p.get("iconUrl", "")} for p in (data or [])]
    _list_cache = (time.monotonic(), items)
    return items


@router.get("")
async def list_priorities(request: Request):
    """List all available priorities from Jira."""
    return await _priorities(request)


@router.get("/{priority_id}/icon")
async def priority_icon(request: Request, priority_id: str = Path(pattern=r"^\d+$")):
    """The priority's own Jira icon (custom avatars need auth, so it is proxied)."""
    match = next((p for p in await _priorities(request) if p["id"] == priority_id), None)
    if not match or not match["iconUrl"]:
        raise HTTPException(status_code=404, detail="No icon")
    return await proxy_icon(request, match["iconUrl"])
