"""Sprints (read-only): the active/future sprints of a project's boards, for the Home page."""

import logging
from fastapi import APIRouter, Request
from ..deps import authed_jira_request
from .issues import jql_str

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/sprints", tags=["sprints"])


async def _list_sprints_platform(request, project: str | None, state: str | None):
    """Fallback: fetch sprints via Platform API (JQL search on customfield_10020).

    Used when the Agile API is not available for the project.
    Searches for issues in open/future/closed sprints and extracts sprint metadata.
    """
    sprint_state = state or "active"
    jql_fns = []
    if "active" in sprint_state:
        jql_fns.append("openSprints()")
    if "future" in sprint_state:
        jql_fns.append("futureSprints()")
    if "closed" in sprint_state:
        jql_fns.append("closedSprints()")

    if not jql_fns:
        jql_fns = ["openSprints()"]

    jql_parts = " OR ".join(f"sprint in {fn}" for fn in jql_fns)
    jql = f"({jql_parts})"
    if project:
        jql = f"project = {jql_str(project)} AND {jql}"
    jql += " ORDER BY updated DESC"

    try:
        data = await authed_jira_request(request, "GET", "/search/jql", params={
            "jql": jql,
            "maxResults": 200,
            "fields": "customfield_10020,project,issuetype",
        })
    except Exception as e:
        logger.warning("Platform API sprint search failed: %s", e)
        return {"sprints": []}

    # Extract unique sprints from customfield_10020, with project key per board
    seen_ids: set[int] = set()
    board_project: dict[int, str] = {}  # boardId → projectKey
    sprints = []
    for issue in (data or {}).get("issues", []):
        fields = issue.get("fields", {})
        issue_project = fields.get("project", {}).get("key", "")
        sprint_field = fields.get("customfield_10020") or []
        for s in (sprint_field if isinstance(sprint_field, list) else [sprint_field]):
            if not isinstance(s, dict):
                continue
            sid = s.get("id")
            bid = s.get("boardId", 0)
            if issue_project and bid:
                board_project[bid] = issue_project
            if sid and sid not in seen_ids:
                seen_ids.add(sid)
                sprints.append({
                    "id": sid,
                    "name": s.get("name", ""),
                    "state": s.get("state", ""),
                    "startDate": s.get("startDate"),
                    "endDate": s.get("endDate"),
                    "goal": s.get("goal", ""),
                    "boardId": bid,
                    "boardName": "",
                    "projectKey": "",  # Filled below
                })
    # Fill project keys from board→project mapping
    # Also fetch project styles for URL construction
    project_styles: dict[str, str] = {}
    try:
        projects_data = await authed_jira_request(request, "GET", "/project")
        for p in (projects_data or []):
            project_styles[p.get("key", "")] = p.get("style", "next-gen")
    except Exception:
        pass

    for sprint in sprints:
        pk = board_project.get(sprint["boardId"], "")
        sprint["projectKey"] = pk
        sprint["projectTypeKey"] = "software"  # Default for sprints
        # Determine style: classic projects need /c/ in URL
        style = project_styles.get(pk, "next-gen")
        if style == "classic":
            sprint["projectTypeKey"] = "software-classic"

    logger.info("Platform API fallback: found %d sprints via JQL", len(sprints))
    return {"sprints": sprints}


@router.get("")
async def list_sprints(request: Request,
    project: str | None = None,
    state: str | None = None,
):
    """List boards and their sprints.

    Uses Agile API with full pagination (boards + sprints per board).
    Falls back to Platform API (JQL) if Agile API fails entirely.
    Merges results from both sources and deduplicates by sprint ID.

    Args:
        project: Filter by project key.
        state: Comma-separated sprint states (active, future, closed). Defaults to active.
    """
    sprint_state = state or "active"

    # ── Step 1: Try Agile API with pagination ──
    agile_sprints: list[dict] = []
    try:
        # Paginate boards (default maxResults is only 50)
        all_boards: list[dict] = []
        start_at = 0
        while True:
            params: dict = {"startAt": start_at, "maxResults": 100}
            if project:
                params["projectKeyOrId"] = project
            boards_data = await authed_jira_request(request, "GET", "/board", base="agile", params=params)
            boards = (boards_data or {}).get("values", [])
            all_boards.extend(boards)
            if (boards_data or {}).get("isLast", True) or len(boards) == 0:
                break
            start_at += len(boards)

        logger.info("Agile API: found %d boards", len(all_boards))

        # Paginate sprints per board
        seen_ids: set[int] = set()
        for board in all_boards:
            board_id = board["id"]
            if board.get("type") == "kanban":
                continue  # kanban boards never have sprints (Jira answers 400 "does not support sprints")
            try:
                sp_start = 0
                while True:
                    sprint_data = await authed_jira_request(request,
                        "GET",
                        f"/board/{board_id}/sprint",
                        base="agile",
                        params={"state": sprint_state, "startAt": sp_start, "maxResults": 100},
                    )
                    values = (sprint_data or {}).get("values", [])
                    for s in values:
                        sid = s["id"]
                        if sid not in seen_ids:
                            seen_ids.add(sid)
                            location = board.get("location", {})
                            agile_sprints.append({
                                "id": sid,
                                "name": s["name"],
                                "state": s.get("state"),
                                "startDate": s.get("startDate"),
                                "endDate": s.get("endDate"),
                                "goal": s.get("goal", ""),
                                "boardId": board_id,
                                "boardName": board.get("name", ""),
                                "projectKey": location.get("projectKey", ""),
                                "projectTypeKey": location.get("projectTypeKey", ""),
                            })
                    if (sprint_data or {}).get("isLast", True) or len(values) == 0:
                        break
                    sp_start += len(values)
            except Exception:
                # Kanban boards don't support sprints — skip
                continue

        logger.info("Agile API: found %d sprints across %d boards", len(agile_sprints), len(all_boards))
    except Exception as e:
        logger.warning("Agile API failed (%s) — will use Platform API only", e)

    # ── Step 2: Also try Platform API (JQL) for sprints not found via Agile ──
    platform_result = await _list_sprints_platform(request, project, sprint_state)
    platform_sprints = platform_result.get("sprints", [])

    # ── Step 3: Merge and deduplicate by sprint ID ──
    merged: dict[int, dict] = {}
    for s in agile_sprints:
        merged[s["id"]] = s
    for s in platform_sprints:
        if s["id"] not in merged:
            merged[s["id"]] = s

    sprints = list(merged.values())
    logger.info("Total sprints after merge: %d (Agile: %d, Platform: %d, unique: %d)",
                len(sprints), len(agile_sprints), len(platform_sprints), len(merged))

    # Resolve project styles for URL construction (classic needs /c/)
    if sprints:
        try:
            projects_data = await authed_jira_request(request, "GET", "/project")
            styles = {p.get("key"): p.get("style") for p in (projects_data or [])}
            for sprint in sprints:
                if styles.get(sprint["projectKey"]) == "classic":
                    sprint["projectTypeKey"] = "software-classic"
                elif sprint["projectTypeKey"] == "business":
                    pass  # Keep as-is
        except Exception:
            pass

    # Sort: active first, then future, then closed; within each group by name
    state_order = {"active": 0, "future": 1, "closed": 2}
    sprints.sort(key=lambda s: (state_order.get(s.get("state", ""), 9), s.get("name", "")))

    return {"sprints": sprints}
