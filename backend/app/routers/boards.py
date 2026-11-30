"""Board & Sprint endpoints (Jira Agile API)."""

import logging
from fastapi import APIRouter, Query, Request
from ..jira_client import jira_request
from ..deps import authed_jira_request
from .issues import _format_issue, jql_str

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/boards", tags=["boards"])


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


@router.get("/{board_id}")
async def get_board(request: Request, board_id: int):
    """Get board configuration with columns."""
    config = await authed_jira_request(request, "GET", f"/board/{board_id}/configuration", base="agile")
    columns = []
    for col in (config or {}).get("columnConfig", {}).get("columns", []):
        statuses = [s.get("id") for s in col.get("statuses", [])]
        columns.append({
            "name": col["name"],
            "statusIds": statuses,
        })
    return {
        "id": board_id,
        "name": (config or {}).get("name", ""),
        "columns": columns,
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
    board = await authed_jira_request(request, "GET", f"/board/{board_id}", base="agile")
    config = await authed_jira_request(request, "GET", f"/board/{board_id}/configuration", base="agile")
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
        jql.append("assignee = currentUser()" if assignee == "me" else f"assignee = {jql_str(assignee)}")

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

    return {
        "board": {"id": board_id, "name": (board or {}).get("name", ""), "type": board_type},
        "columns": columns,
        "hasBacklog": bool(hidden_status_ids) or any(c["isBacklog"] for c in columns),
        "doneDays": done_days,
        "issues": issues,
        "total": total,
        "truncated": len(issues) < total,
    }


@router.get("/{board_id}/sprint")
async def get_active_sprint(request: Request, board_id: int):
    """Get active sprint with issues."""
    sprints = await authed_jira_request(request,
        "GET", f"/board/{board_id}/sprint", base="agile", params={"state": "active"}
    )
    values = (sprints or {}).get("values", [])
    if not values:
        return {"sprint": None, "issues": []}

    sprint = values[0]
    issues = await authed_jira_request(request,
        "GET",
        f"/sprint/{sprint['id']}/issue",
        base="agile",
        params={"maxResults": 100},
    )

    return {
        "sprint": {
            "id": sprint["id"],
            "name": sprint["name"],
            "state": sprint.get("state"),
            "startDate": sprint.get("startDate"),
            "endDate": sprint.get("endDate"),
            "goal": sprint.get("goal", ""),
        },
        "issues": [
            {
                "id": i["id"],
                "key": i["key"],
                "summary": i.get("fields", {}).get("summary", ""),
                "status": i.get("fields", {}).get("status", {}).get("name", ""),
                "statusCategory": i.get("fields", {}).get("status", {}).get("statusCategory", {}).get("key", ""),
                "priority": (i.get("fields", {}).get("priority") or {}).get("name", ""),
                "assignee": (i.get("fields", {}).get("assignee") or {}).get("displayName", ""),
                "assigneeAvatar": (i.get("fields", {}).get("assignee") or {}).get("avatarUrls", {}).get("24x24", ""),
                "type": (i.get("fields", {}).get("issuetype") or {}).get("name", ""),
                "typeIcon": (i.get("fields", {}).get("issuetype") or {}).get("iconUrl", ""),
                "storyPoints": i.get("fields", {}).get("story_points"),
            }
            for i in (issues or {}).get("issues", [])
        ],
    }
