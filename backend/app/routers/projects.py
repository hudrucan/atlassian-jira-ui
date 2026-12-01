"""Project endpoints."""

from fastapi import APIRouter, Path, Query, Request
from pydantic import BaseModel
from slowapi import Limiter
from slowapi.util import get_remote_address
from .. import ttl_cache
from ..deps import authed_jira_request
from ..config import get_settings

limiter = Limiter(key_func=get_remote_address)


class CreateProjectRequest(BaseModel):
    """Request body for creating a Jira project."""
    key: str
    name: str
    project_type_key: str = "software"  # software, service_desk, business
    lead_account_id: str | None = None
    description: str = ""

router = APIRouter(prefix="/api/projects", tags=["projects"])

PROJECTS_TTL = 600


@router.get("")
async def list_projects(request: Request):
    """List all accessible projects."""
    # No expand=description: the UI never shows it. Cached: ~1s from Jira and rarely changes.
    data = await ttl_cache.cached(
        "projects", PROJECTS_TTL, lambda: authed_jira_request(request, "GET", "/project")
    )
    return [
        {
            "id": p["id"],
            "key": p["key"],
            "name": p["name"],
            "avatarUrl": p.get("avatarUrls", {}).get("48x48"),
            "style": p.get("style"),
        }
        for p in (data or [])
    ]


@router.post("")
@limiter.limit(get_settings().rate_limit_mutation)
async def create_project(request: Request, body: CreateProjectRequest):
    """Create a new Jira project."""
    payload: dict = {
        "key": body.key.upper(),
        "name": body.name,
        "projectTypeKey": body.project_type_key,
        "description": body.description,
    }
    if body.lead_account_id:
        payload["leadAccountId"] = body.lead_account_id
    result = await authed_jira_request(request, "POST", "/project", json=payload)
    ttl_cache.invalidate("projects")
    return {"status": "created", "project": result}


def _project_summary(p: dict) -> dict:
    return {
        "id": p["id"],
        "key": p["key"],
        "name": p["name"],
        "avatarUrl": (p.get("avatarUrls") or {}).get("48x48"),
    }


# Declared before /{key} so "search"/"recent" aren't taken as project keys.
@router.get("/search")
async def search_projects(
    request: Request,
    query: str = Query(default="", max_length=100),
    max_results: int = Query(default=20, ge=1, le=50),
):
    """Server-side project search (key or name), for pickers that shouldn't list every project."""
    data = await authed_jira_request(
        request,
        "GET",
        "/project/search",
        params={"query": query, "maxResults": max_results, "orderBy": "name"},
    )
    return [_project_summary(p) for p in (data or {}).get("values", [])]


@router.get("/recent")
async def recent_projects(request: Request, max_results: int = Query(default=8, ge=1, le=20)):
    """Projects the user recently viewed in Jira (most recent first)."""
    data = await authed_jira_request(request, "GET", "/project/recent", params={"maxResults": max_results})
    return [_project_summary(p) for p in (data or [])]


@router.get("/{key}")
async def get_project(request: Request, key: str):
    """Get project details."""
    return await authed_jira_request(request, "GET", f"/project/{key}")


@router.get("/{key}/members")
async def list_project_members(
    request: Request,
    key: str,
    max_results: int = Query(default=50, le=1000),
    query: str = Query(default="", max_length=100),
):
    """Users assignable to issues in a project; `query` searches them by name/email on Jira's side."""
    params: dict = {"project": key, "maxResults": max_results}
    if query.strip():
        params["query"] = query.strip()
    data = await authed_jira_request(request,
        "GET",
        "/user/assignable/search",
        params=params,
    )
    return [
        {
            "accountId": u.get("accountId", ""),
            "displayName": u.get("displayName", ""),
            "avatarUrl": u.get("avatarUrls", {}).get("48x48", ""),
            "active": u.get("active", True),
        }
        for u in (data or [])
        if u.get("accountType") == "atlassian"
    ]


@router.get("/{key}/issue-types")
async def list_issue_types(request: Request, key: str = Path(pattern=r"^[A-Z][A-Z0-9_]*$")):
    """Issue types you can create in this project (its own scheme; sub-tasks need a parent, so left out)."""
    data = await authed_jira_request(
        request, "GET", f"/issue/createmeta/{key}/issuetypes", params={"maxResults": 100}
    )
    return [
        {"id": str(t.get("id", "")), "name": t.get("name", ""), "iconUrl": t.get("iconUrl", "")}
        for t in (data or {}).get("issueTypes", [])
        if t.get("name") and not t.get("subtask")
    ]
