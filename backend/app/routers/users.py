"""Current Jira user (whoever the resolved credentials belong to)."""

from fastapi import APIRouter, Request
from ..deps import authed_jira_request
from .issues import _format_user

router = APIRouter(prefix="/api", tags=["users"])


@router.get("/myself")
async def get_myself(request: Request):
    """Return the Jira account the backend is acting as (used to gate comment edit/delete)."""
    return _format_user(await authed_jira_request(request, "GET", "/myself"))
