"""Issue endpoints."""

import asyncio
from datetime import datetime, timezone
import logging
import re
from fastapi import APIRouter, HTTPException, Path, Query, Request
from pydantic import BaseModel
import httpx
from slowapi import Limiter
from slowapi.util import get_remote_address
from .. import ttl_cache
from ..deps import authed_jira_request
from ..config import get_settings

limiter = Limiter(key_func=get_remote_address)
logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/issues", tags=["issues"])


def _extract_adf_text(adf: dict | None) -> str:
    """Extract plain text from Atlassian Document Format."""
    if not adf or not isinstance(adf, dict):
        return ""
    texts = []
    for node in adf.get("content", []):
        if node.get("type") == "paragraph":
            for inline in node.get("content", []):
                if inline.get("type") == "text":
                    texts.append(inline.get("text", ""))
        elif node.get("type") in ("heading", "codeBlock", "blockquote"):
            for inline in node.get("content", []):
                if inline.get("type") == "text":
                    texts.append(inline.get("text", ""))
    return "\n".join(texts)


def _format_issue(issue: dict) -> dict:
    """Normalize a Jira issue to a clean frontend shape."""
    fields = issue.get("fields", {})
    return {
        "id": issue["id"],
        "key": issue["key"],
        "summary": fields.get("summary", ""),
        "description": _extract_adf_text(fields.get("description")),
        "descriptionAdf": fields.get("description"),
        "status": {
            "id": str(fields.get("status", {}).get("id", "")),
            "name": fields.get("status", {}).get("name", ""),
            "category": fields.get("status", {})
            .get("statusCategory", {})
            .get("key", ""),
        },
        "parent": _format_related(fields.get("parent")),
        "priority": {
            "name": (fields.get("priority") or {}).get("name", ""),
            "iconUrl": (fields.get("priority") or {}).get("iconUrl", ""),
        },
        "type": {
            "id": str((fields.get("issuetype") or {}).get("id", "")),
            "name": (fields.get("issuetype") or {}).get("name", ""),
            "iconUrl": (fields.get("issuetype") or {}).get("iconUrl", ""),
        },
        "assignee": _format_user(fields.get("assignee")),
        "reporter": _format_user(fields.get("reporter")),
        "project": {
            "key": (fields.get("project") or {}).get("key", ""),
            "name": (fields.get("project") or {}).get("name", ""),
        },
        "labels": fields.get("labels", []),
        "created": fields.get("created"),
        "updated": fields.get("updated"),
        "dueDate": fields.get("duedate"),
        # When it entered its status category (for done work: when it was finished).
        "statusChangedAt": fields.get("statuscategorychangedate"),
    }


def _format_related(ref: dict | None) -> dict | None:
    """Compact shape for an issue referenced by another (parent, child, linked issue)."""
    if not ref or not ref.get("key"):
        return None
    f = ref.get("fields") or {}
    status = f.get("status") or {}
    return {
        "key": ref["key"],
        "summary": f.get("summary", ""),
        "status": {
            "name": status.get("name", ""),
            "category": (status.get("statusCategory") or {}).get("key", ""),
        },
        "type": {
            "id": str((f.get("issuetype") or {}).get("id", "")),
            "name": (f.get("issuetype") or {}).get("name", ""),
            "iconUrl": (f.get("issuetype") or {}).get("iconUrl", ""),
        },
    }


def _format_link(link: dict) -> dict | None:
    """One issue link, phrased from this issue's side ("blocks", "is blocked by", …)."""
    t = link.get("type") or {}
    if link.get("outwardIssue"):
        relation, other = t.get("outward") or t.get("name", ""), link["outwardIssue"]
    elif link.get("inwardIssue"):
        relation, other = t.get("inward") or t.get("name", ""), link["inwardIssue"]
    else:
        return None
    related = _format_related(other)
    return {"id": str(link.get("id", "")), "relation": relation, "issue": related} if related else None


def jql_str(value: str) -> str:
    """Quote a user-supplied value for JQL."""
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


ASSIGNEE_ME = "me"
ASSIGNEE_UNASSIGNED = "__unassigned__"


def assignee_jql(value: str) -> str:
    """Assignee filter → JQL ("me" and "__unassigned__" are special values from the UI)."""
    if value == ASSIGNEE_ME:
        return "assignee = currentUser()"
    if value == ASSIGNEE_UNASSIGNED:
        return "assignee is EMPTY"
    return f"assignee = {jql_str(value)}"


def _format_user(user: dict | None) -> dict | None:
    if not user:
        return None
    return {
        "accountId": user.get("accountId"),
        "displayName": user.get("displayName", ""),
        "avatarUrl": user.get("avatarUrls", {}).get("48x48", ""),
    }


SORT_FIELD_MAP = {
    "key": "key",
    "type": "issuetype",
    "summary": "summary",
    "status": "status",
    "priority": "priority",
    "assignee": "assignee",
    "updated": "updated",
}


@router.get("")
async def list_issues(
    request: Request,
    project: str | None = None,
    status: str | None = None,
    assignee: str | None = None,
    type: str | None = None,
    sort_by: str = Query(default="updated"),
    sort_order: str = Query(default="DESC"),
    max_results: int = Query(default=50, ge=1, le=200),
    next_page_token: str | None = Query(default=None, max_length=4096),
    involving: str | None = Query(default=None, pattern="^me$"),
    done_days: int | None = Query(default=None, ge=1, le=90),
    updated_days: int | None = Query(default=None, ge=1, le=365),
):
    """List issues with optional filters, one page at a time.

    Jira's /search/jql pages with an opaque `nextPageToken` (it ignores startAt and returns no
    total): pass the previous page's `nextPageToken` to get the next one; it is null on the last.
    involving=me limits to issues the current user is assigned to, reported or watches.
    done_days=N keeps finished issues only if they were finished within the last N days.
    updated_days=N leaves out issues nobody has touched for N days (stale work).
    """
    jql_parts = []
    if involving:
        jql_parts.append("(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser())")
    if project:
        jql_parts.append(f"project = {jql_str(project)}")
    if status:
        jql_parts.append(f"status = {jql_str(status)}")
    if assignee:
        jql_parts.append(assignee_jql(assignee))
    if type:
        jql_parts.append(f"issuetype = {jql_str(type)}")
    if done_days:
        jql_parts.append(f"(statusCategory != Done OR statusCategoryChangedDate >= -{done_days}d)")
    if updated_days:
        jql_parts.append(f"updated >= -{updated_days}d")

    jql = " AND ".join(jql_parts) if jql_parts else "created IS NOT EMPTY"
    jql_field = SORT_FIELD_MAP.get(sort_by, "updated")
    order = "ASC" if sort_order.upper() == "ASC" else "DESC"
    jql += f" ORDER BY {jql_field} {order}"

    # No description: lists never show it, and its ADF is most of the payload (~25KB per issue).
    fields = "summary,status,priority,issuetype,assignee,reporter,project,labels,created,updated,duedate,statuscategorychangedate"
    data = await authed_jira_request(
        request,
        "GET",
        "/search/jql",
        params={
            "jql": jql,
            "maxResults": max_results,
            "fields": fields,
            **({"nextPageToken": next_page_token} if next_page_token else {}),
        },
    )

    issues = [_format_issue(i) for i in (data or {}).get("issues", [])]
    next_token = (data or {}).get("nextPageToken") or None
    if (data or {}).get("isLast"):
        next_token = None
    return {
        "issues": issues,
        # Issues in this page; Jira's search no longer reports how many match in all.
        "total": len(issues),
        "nextPageToken": next_token,
    }


def _transition_target(t: dict) -> dict:
    to = t.get("to") or {}
    return {
        "toStatusId": str(to.get("id", "")),
        "toStatus": to.get("name", ""),
        "toCategory": (to.get("statusCategory") or {}).get("key", ""),
    }


ISSUE_KEY_RE = re.compile(r"^[A-Z][A-Z0-9_]*-\d+$")
CATEGORY_RANK = {"new": 0, "indeterminate": 1, "done": 2}
BULK_LIMIT = 50


ACTIVITY_LIMIT = 100
ACTIVITY_TTL = 120
ACTIVITY_PEOPLE = 6


@router.get("/activity")
async def issue_activity(request: Request, ids: list[str] = Query(min_length=1, max_length=ACTIVITY_LIMIT)):
    """Per issue: when it last changed status, and who has worked on it (newest first).

    {issueId: {"since": ISO | absent, "people": [{accountId, displayName, avatarUrl}]}}
    "Worked on" = commented, moved its status or reassigned it, or reported it (like Jira's avatars
    in "For you"). Two Jira calls side by side (a bulk changelog limited to status/assignee and one
    search for comments); the raw ~400KB is reduced to a few KB here, and cached for two minutes.
    """
    clean = sorted({i for i in ids if i.isdigit()})
    if not clean:
        raise HTTPException(status_code=400, detail="ids must be numeric issue ids")

    async def changelog() -> list[dict]:
        logs: list[dict] = []
        token: str | None = None
        while True:
            body: dict = {"issueIdsOrKeys": clean, "fieldIds": ["status", "assignee"], "maxResults": 1000}
            if token:
                body["nextPageToken"] = token
            data = await authed_jira_request(request, "POST", "/changelog/bulkfetch", json=body) or {}
            logs += data.get("issueChangeLogs", [])
            token = data.get("nextPageToken")
            if not token:
                return logs

    async def comments() -> list[dict]:
        data = await authed_jira_request(
            request, "GET", "/search/jql",
            params={"jql": f"id in ({','.join(clean)})", "maxResults": ACTIVITY_LIMIT, "fields": "comment,reporter"},
        ) or {}
        return data.get("issues", [])

    async def load() -> dict[str, dict]:
        logs, issues = await asyncio.gather(changelog(), comments())
        seen: dict[str, dict[str, tuple[int, dict]]] = {i: {} for i in clean}  # issue -> person -> (latest ms, user)
        since: dict[str, int] = {}

        def touch(issue_id: str, user: dict | None, when_ms: int) -> None:
            if not user or not user.get("accountId") or issue_id not in seen:
                return
            prev = seen[issue_id].get(user["accountId"])
            if not prev or when_ms > prev[0]:
                seen[issue_id][user["accountId"]] = (when_ms, user)

        for log in logs:
            issue_id = str(log.get("issueId"))
            for h in log.get("changeHistories", []):
                created = h.get("created")
                if not isinstance(created, (int, float)):
                    continue
                touch(issue_id, h.get("author"), int(created))
                if any(item.get("fieldId") == "status" or item.get("field") == "status" for item in h.get("items", [])):
                    since[issue_id] = max(since.get(issue_id, 0), int(created))
        for issue in issues:
            issue_id = str(issue.get("id"))
            fields = issue.get("fields") or {}
            touch(issue_id, fields.get("reporter"), 0)
            for c in (fields.get("comment") or {}).get("comments", []):
                created = _parse_jira_time(c.get("created"))
                touch(issue_id, c.get("author"), created)

        out: dict[str, dict] = {}
        for issue_id, people in seen.items():
            ranked = sorted(people.values(), key=lambda p: -p[0])[:ACTIVITY_PEOPLE]
            entry: dict = {"people": [_format_user(u) for _, u in ranked]}
            if issue_id in since:
                entry["since"] = datetime.fromtimestamp(since[issue_id] / 1000, tz=timezone.utc).isoformat()
            out[issue_id] = entry
        return out

    try:
        return await ttl_cache.cached(f"activity:{','.join(clean)}", ACTIVITY_TTL, load)
    except httpx.HTTPStatusError as e:
        raise HTTPException(status_code=e.response.status_code, detail="Jira request failed") from e


def _parse_jira_time(value: str | None) -> int:
    """Jira timestamp (2026-11-30T10:15:00.000+0700) -> epoch ms; 0 when missing or odd."""
    if not value:
        return 0
    try:
        return int(datetime.strptime(value, "%Y-%m-%dT%H:%M:%S.%f%z").timestamp() * 1000)
    except ValueError:
        return 0


@router.get("/transitions")
async def bulk_transitions(request: Request, keys: list[str] = Query(min_length=1, max_length=BULK_LIMIT)):
    """Statuses the given issues can move to, from each issue's own workflow.

    One entry per target status, with the transition to use for every issue that can reach it
    (issues in different projects/workflows may only share some targets).
    """
    keys = list(dict.fromkeys(keys))
    if any(not ISSUE_KEY_RE.match(k) for k in keys):
        raise HTTPException(status_code=422, detail="Invalid issue key")

    sem = asyncio.Semaphore(8)

    async def one(key: str):
        async with sem:
            try:
                data = await authed_jira_request(request, "GET", f"/issue/{key}/transitions")
            except httpx.HTTPStatusError:
                return key, None
        return key, (data or {}).get("transitions", [])

    results = await asyncio.gather(*(one(k) for k in keys))
    targets: dict[str, dict] = {}
    failed = []
    for key, transitions in results:
        if transitions is None:
            failed.append(key)
            continue
        for t in transitions:
            to = _transition_target(t)
            if not to["toStatusId"]:
                continue
            entry = targets.setdefault(
                to["toStatusId"],
                {"statusId": to["toStatusId"], "name": to["toStatus"], "category": to["toCategory"], "transitions": {}},
            )
            entry["transitions"].setdefault(key, str(t["id"]))
    ordered = sorted(targets.values(), key=lambda e: (CATEGORY_RANK.get(e["category"], 1), e["name"].lower()))
    return {"targets": ordered, "failed": failed}


@router.get("/{key}")
async def get_issue(request: Request, key: str):
    """Get issue details."""
    data = await authed_jira_request(
        request, "GET", f"/issue/{key}", params={"expand": "transitions"}
    )
    issue = _format_issue(data)
    issue["transitions"] = [
        {
            "id": t["id"],
            "name": t["name"],
            # Lets the board pick the transition that lands in a given column / status category.
            **_transition_target(t),
        }
        for t in (data or {}).get("transitions", [])
    ]
    # Include time tracking fields
    fields = (data or {}).get("fields", {})
    tt = fields.get("timetracking", {}) or {}
    issue["timeTracking"] = {
        "originalEstimate": tt.get("originalEstimate", ""),
        "remainingEstimate": tt.get("remainingEstimate", ""),
        "timeSpent": tt.get("timeSpent", ""),
        "originalEstimateSeconds": tt.get("originalEstimateSeconds", 0),
        "remainingEstimateSeconds": tt.get("remainingEstimateSeconds", 0),
        "timeSpentSeconds": tt.get("timeSpentSeconds", 0),
    }
    issue["attachments"] = [
        _format_attachment(a) for a in fields.get("attachment") or []
    ]
    issue["commentCount"] = (fields.get("comment") or {}).get("total", 0)
    issue["links"] = [l for l in (_format_link(x) for x in fields.get("issuelinks") or []) if l]
    return issue


CHILD_FIELDS = "summary,status,priority,issuetype,assignee,updated"


@router.get("/{key}/children")
async def get_children(request: Request, key: str, max_results: int = Query(default=100, ge=1, le=100)):
    """Issues whose parent is `key`: an epic's stories/tasks, or a story's subtasks."""
    if not key.replace("-", "").isalnum():
        raise HTTPException(status_code=422, detail="Invalid issue key")
    data = await authed_jira_request(
        request,
        "GET",
        "/search/jql",
        params={"jql": f"parent = {jql_str(key)} ORDER BY Rank ASC", "maxResults": max_results, "fields": CHILD_FIELDS},
    )
    issues = [_format_issue(i) for i in (data or {}).get("issues", [])]
    progress = {"new": 0, "indeterminate": 0, "done": 0}
    for i in issues:
        cat = i["status"]["category"]
        progress[cat if cat in progress else "new"] += 1
    return {
        "issues": issues,
        # /search/jql pages with tokens and omits totals; flag when the list is cut off.
        "truncated": not (data or {}).get("isLast", True),
        "progress": progress,
    }


_CONFLUENCE_PAGE_ID = re.compile(r"(?:pageId=|/pages/)(\d+)")


def _confluence_page_id(url: str) -> str | None:
    m = _CONFLUENCE_PAGE_ID.search(url or "")
    return m.group(1) if m and "/wiki/" in url else None


@router.get("/{key}/confluence")
async def get_confluence_links(request: Request, key: str = Path(pattern=r"^[A-Z][A-Z0-9_]*-\d+$")):
    """Confluence pages linked to the issue (Jira remote links), with their page ids."""
    try:
        links = await authed_jira_request(request, "GET", f"/issue/{key}/remotelink")
    except httpx.HTTPStatusError:
        return []
    pages = []
    for link in links or []:
        obj = link.get("object") or {}
        page_id = _confluence_page_id(obj.get("url", ""))
        app_type = ((link.get("application") or {}).get("type") or "").lower()
        if page_id and ("confluence" in app_type or "/wiki/" in obj.get("url", "")):
            pages.append({"id": str(link.get("id", "")), "pageId": page_id, "title": obj.get("title") or "Confluence page", "url": obj.get("url")})
    return pages


def _format_attachment(a: dict) -> dict:
    """Normalize a Jira attachment. Bytes are fetched via /api/attachments/{id}/…"""
    return {
        "id": str(a.get("id", "")),
        "filename": a.get("filename", ""),
        "mimeType": a.get("mimeType", ""),
        "size": a.get("size", 0),
        "created": a.get("created"),
        "author": _format_user(a.get("author")),
        "hasThumbnail": bool(a.get("thumbnail")),
    }


class CreateIssueRequest(BaseModel):
    project: str
    summary: str
    description: str = ""
    issue_type: str = "Task"
    priority: str | None = None
    assignee: str | None = None


@router.post("")
@limiter.limit(get_settings().rate_limit_mutation)
async def create_issue(request: Request, req: CreateIssueRequest):
    """Create a new issue."""
    payload = {
        "fields": {
            "project": {"key": req.project},
            "summary": req.summary,
            "issuetype": {"name": req.issue_type},
        }
    }
    if req.description:
        payload["fields"]["description"] = {
            "type": "doc",
            "version": 1,
            "content": [
                {
                    "type": "paragraph",
                    "content": [{"type": "text", "text": req.description}],
                }
            ],
        }
    if req.priority:
        payload["fields"]["priority"] = {"name": req.priority}
    if req.assignee:
        payload["fields"]["assignee"] = {"accountId": req.assignee}

    return await authed_jira_request(request, "POST", "/issue", json=payload)


class UpdateIssueRequest(BaseModel):
    summary: str | None = None
    description: str | None = None
    description_adf: dict | None = None
    priority: str | None = None
    assignee: str | None = None
    duedate: str | None = "__unset__"
    labels: list[str] | None = None


@router.patch("/{key}")
@limiter.limit(get_settings().rate_limit_mutation)
async def update_issue(request: Request, key: str, req: UpdateIssueRequest):
    """Update an issue."""
    fields = {}
    if req.summary:
        fields["summary"] = req.summary
    if req.description_adf is not None:
        fields["description"] = req.description_adf
    elif req.description is not None:
        fields["description"] = {
            "type": "doc",
            "version": 1,
            "content": [
                {
                    "type": "paragraph",
                    "content": [{"type": "text", "text": req.description}],
                }
            ],
        }
    if req.priority:
        fields["priority"] = {"name": req.priority}
    if req.assignee:
        fields["assignee"] = {"accountId": req.assignee}
    if req.duedate != "__unset__":
        fields["duedate"] = req.duedate
    if req.labels is not None:
        fields["labels"] = req.labels

    try:
        await authed_jira_request(
            request, "PUT", f"/issue/{key}", json={"fields": fields}
        )
    except httpx.HTTPStatusError as e:
        logger.error("Failed to update issue %s: %s", key, e.response.text)
        raise HTTPException(status_code=e.response.status_code, detail=e.response.text)
    return {"status": "ok", "key": key}


class TransitionRequest(BaseModel):
    transition_id: str


@router.post("/{key}/transition")
@limiter.limit(get_settings().rate_limit_mutation)
async def transition_issue(request: Request, key: str, req: TransitionRequest):
    """Transition an issue to a new status."""
    await authed_jira_request(
        request,
        "POST",
        f"/issue/{key}/transitions",
        json={"transition": {"id": req.transition_id}},
    )
    return {"status": "ok", "key": key}


def _format_worklog(entry: dict) -> dict:
    """Normalize a Jira worklog entry."""
    author = entry.get("author", {})
    return {
        "id": entry.get("id", ""),
        "timeSpent": entry.get("timeSpent", ""),
        "timeSpentSeconds": entry.get("timeSpentSeconds", 0),
        "comment": _extract_adf_text(entry.get("comment")),
        "created": entry.get("created", ""),
        "updated": entry.get("updated", ""),
        "author": {
            "accountId": author.get("accountId", ""),
            "displayName": author.get("displayName", ""),
            "avatarUrl": author.get("avatarUrls", {}).get("48x48", ""),
        },
    }


@router.get("/{key}/worklog")
async def get_worklogs(request: Request, key: str):
    """Get work logs for an issue."""
    data = await authed_jira_request(request, "GET", f"/issue/{key}/worklog")
    worklogs = [_format_worklog(w) for w in (data or {}).get("worklogs", [])]
    return {"worklogs": worklogs, "total": (data or {}).get("total", len(worklogs))}
