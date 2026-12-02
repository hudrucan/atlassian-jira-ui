"""Board & Sprint endpoints (Jira Agile API)."""

import asyncio
import logging
from fastapi import APIRouter, Query, Request
from .. import ttl_cache
from ..deps import authed_jira_request
from ..epic_colors import attach_parent_colors
from .issues import _format_issue, assignee_jql, jql_str

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/boards", tags=["boards"])

# A board's type, columns and filter change rarely; caching them saves two Jira calls per board load.
BOARD_SETUP_TTL = 600


@router.get("")
async def list_boards(request: Request, project: str | None = None):
    """List Scrum/Kanban boards."""
    params = {}
    if project:
        params["projectKeyOrId"] = project
    try:
        data = await authed_jira_request(request, "GET", "/board", base="agile", params=params)
    except Exception as e:
        logger.warning("Failed to fetch boards: %s", e)
        return {"boards": []}
    return {
        "boards": [
            {
                "id": b["id"],
                "name": b["name"],
                "type": b.get("type", ""),
                "projectKey": b.get("location", {}).get("projectKey", ""),
            }
            for b in (data or {}).get("values", [])
        ]
    }


BOARD_ISSUE_FIELDS = "summary,status,priority,issuetype,assignee,updated,parent"
BOARD_PAGE = 100
BOARD_MAX_ISSUES = 1000


def _is_backlog_column(board_type: str, index: int, name: str) -> bool:
    # Kanban boards with a backlog keep it as the first column, which Jira hides from the board.
    return board_type == "kanban" and index == 0 and name.strip().lower() == "backlog"


@router.get("/{board_id}/issues")
async def get_board_issues(
    request: Request,
    board_id: int,
    status: str | None = None,
    type: str | None = None,
    assignee: str | None = None,
    include_backlog: bool = False,
    done_days: int = Query(default=14, ge=0, le=365),
):
    """Issues as the Jira board shows them, laid out in the board's real columns.

    Applies the board's filter + sub-filter, hides the kanban Backlog column and (like Jira's
    default) issues that reached Done more than `done_days` ago; scrum boards show open sprints.
    """
    board, config = await asyncio.gather(
        ttl_cache.cached(
            f"board:{board_id}", BOARD_SETUP_TTL,
            lambda: authed_jira_request(request, "GET", f"/board/{board_id}", base="agile"),
        ),
        ttl_cache.cached(
            f"board-config:{board_id}", BOARD_SETUP_TTL,
            lambda: authed_jira_request(request, "GET", f"/board/{board_id}/configuration", base="agile"),
        ),
    )
    board_type = (board or {}).get("type", "")

    columns = []
    hidden_status_ids: list[str] = []
    for idx, col in enumerate(((config or {}).get("columnConfig") or {}).get("columns", [])):
        status_ids = [str(s.get("id")) for s in col.get("statuses", [])]
        backlog = _is_backlog_column(board_type, idx, col.get("name", ""))
        if backlog and not include_backlog:
            hidden_status_ids += status_ids
            continue
        if not status_ids:
            continue  # Jira shows empty columns too, but with no statuses nothing can ever land there
        columns.append({"name": col.get("name", ""), "statusIds": status_ids, "isBacklog": backlog})

    jql = []
    sub_query = ((config or {}).get("subQuery") or {}).get("query")
    if sub_query:
        jql.append(f"({sub_query})")
    if board_type == "scrum":
        jql.append("sprint in openSprints()")
    if hidden_status_ids:
        jql.append(f"status not in ({', '.join(hidden_status_ids)})")
    if done_days:
        jql.append(f"(statusCategory != Done OR statusCategoryChangedDate >= -{done_days}d)")
    if status:
        jql.append(f"status = {jql_str(status)}")
    if type:
        jql.append(f"issuetype = {jql_str(type)}")
    if assignee:
        jql.append(assignee_jql(assignee))

    issues: list[dict] = []
    total = 0
    while len(issues) < BOARD_MAX_ISSUES:
        page = await authed_jira_request(
            request,
            "GET",
            f"/board/{board_id}/issue",
            base="agile",
            params={
                "jql": " AND ".join(jql),
                "startAt": len(issues),
                "maxResults": BOARD_PAGE,
                "fields": BOARD_ISSUE_FIELDS,
            },
        )
        batch = (page or {}).get("issues", [])
        total = (page or {}).get("total", len(issues) + len(batch))
        issues += [_format_issue(i) for i in batch]
        if not batch or len(issues) >= total:
            break

    await attach_parent_colors(request, issues)  # one cached search for every epic on the board
    return {
        "board": {"id": board_id, "name": (board or {}).get("name", ""), "type": board_type},
        "columns": columns,
        "hasBacklog": bool(hidden_status_ids) or any(c["isBacklog"] for c in columns),
        "doneDays": done_days,
        "issues": issues,
        "total": total,
        "truncated": len(issues) < total,
    }
