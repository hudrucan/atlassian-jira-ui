"""Issue type icons (Epic, Story, Bug, …) as Jira shows them."""

from fastapi import APIRouter, HTTPException, Path, Request

from .. import ttl_cache
from ..deps import authed_jira_request
from ..icons import proxy_icon

router = APIRouter(prefix="/api/issuetypes", tags=["issuetypes"])

TYPES_TTL = 600


async def _issue_types(request: Request) -> dict[str, str]:
    """Issue type id -> icon URL, for every type the user can see."""
    async def load() -> dict[str, str]:
        data = await authed_jira_request(request, "GET", "/issuetype")
        return {str(t["id"]): t.get("iconUrl", "") for t in (data or []) if t.get("id")}
    return await ttl_cache.cached("issuetypes", TYPES_TTL, load)


@router.get("/{type_id}/icon")
async def issue_type_icon(request: Request, type_id: str = Path(pattern=r"^\d+$")):
    """The issue type's own Jira icon (proxied: custom type avatars need auth)."""
    icon_url = (await _issue_types(request)).get(type_id)
    if not icon_url:
        raise HTTPException(status_code=404, detail="No icon")
    return await proxy_icon(request, icon_url)
