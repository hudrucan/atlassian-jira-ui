"""Current Jira user and user search (for @mentions)."""

import logging
import httpx
from fastapi import APIRouter, Query, Request
from ..deps import authed_jira_request
from .issues import _format_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["users"])


@router.get("/myself")
async def get_myself(request: Request):
    """Return the Jira account the backend is acting as (used to gate comment edit/delete)."""
    return _format_user(await authed_jira_request(request, "GET", "/myself"))


@router.get("/users/search")
async def search_users(
    request: Request,
    query: str = Query(default="", max_length=100),
    issue_key: str | None = Query(default=None, pattern=r"^[A-Z][A-Z0-9_]*-\d+$"),
    max_results: int = Query(default=8, ge=1, le=20),
):
    """People to @mention. With issue_key, only users who can see that issue (like Jira does)."""
    params: dict = {"query": query, "maxResults": max_results}
    path = "/user/search"
    if issue_key:
        params["issueKey"] = issue_key
        path = "/user/viewissue/search"
    try:
        data = await authed_jira_request(request, "GET", path, params=params)
    except httpx.HTTPStatusError as e:
        # Suggestions are best-effort: an empty list beats breaking the editor.
        logger.warning("User search failed (%s): %s", e.response.status_code, e.response.text)
        return []
    return [
        _format_user(u)
        for u in (data or [])
        if u.get("active", True) and u.get("accountType", "atlassian") == "atlassian"
    ]
