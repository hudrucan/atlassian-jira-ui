"""Search endpoints."""

from fastapi import APIRouter, Query, Request
from slowapi import Limiter
from slowapi.util import get_remote_address
from ..deps import authed_jira_request
from ..config import get_settings
from .issues import jql_str

limiter = Limiter(key_func=get_remote_address)
router = APIRouter(prefix="/api/search", tags=["search"])


@router.get("/quick")
@limiter.limit(get_settings().rate_limit_search)
async def quick_search(request: Request,
    q: str = Query(..., description="Text to search for"),
    project: str | None = None,
    max_results: int = Query(default=20, le=50),
):
    """Quick fuzzy text search across issues."""
    jql = f"text ~ {jql_str(q)}"
    if project:
        jql = f"project = {jql_str(project)} AND {jql}"
    jql += " ORDER BY updated DESC"

    fields = "summary,status,project"
    data = await authed_jira_request(request,
        "GET",
        "/search/jql",
        params={"jql": jql, "maxResults": max_results, "fields": fields},
    )
    return {
        "issues": [
            {
                "id": i["id"],
                "key": i["key"],
                "summary": i.get("fields", {}).get("summary", ""),
                "status": i.get("fields", {}).get("status", {}).get("name", ""),
                "statusCategory": ((i.get("fields", {}).get("status") or {}).get("statusCategory") or {}).get("key", ""),
                "project": i.get("fields", {}).get("project", {}).get("key", ""),
            }
            for i in (data or {}).get("issues", [])
        ],
        "total": (data or {}).get("total", 0),
    }
