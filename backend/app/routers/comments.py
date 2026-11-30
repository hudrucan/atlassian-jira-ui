"""Issue comment endpoints (list / add / edit / delete)."""

import logging
from fastapi import APIRouter, HTTPException, Path, Query, Request
from pydantic import BaseModel, Field, field_validator
import httpx
from slowapi import Limiter
from slowapi.util import get_remote_address
from ..deps import authed_jira_request
from ..config import get_settings
from .issues import _format_user

limiter = Limiter(key_func=get_remote_address)
logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/issues", tags=["comments"])

COMMENT_ID = Path(pattern=r"^\d+$")


def _format_comment(c: dict) -> dict:
    """Normalize a Jira comment to a clean frontend shape."""
    return {
        "id": str(c.get("id", "")),
        "author": _format_user(c.get("author")),
        "updateAuthor": _format_user(c.get("updateAuthor")),
        "bodyAdf": c.get("body"),
        "created": c.get("created"),
        "updated": c.get("updated"),
        "visibility": c.get("visibility"),
        "jsdPublic": c.get("jsdPublic", True),
        # Jira threads replies one level deep: a reply carries its root comment's id.
        "parentId": str(c["parentId"]) if c.get("parentId") is not None else None,
    }


class CommentBody(BaseModel):
    body_adf: dict
    parent_id: str | None = Field(default=None, pattern=r"^\d+$")

    @field_validator("body_adf")
    @classmethod
    def _must_be_adf_doc(cls, v: dict) -> dict:
        if v.get("type") != "doc" or not v.get("content"):
            raise ValueError("body_adf must be a non-empty ADF document")
        v.setdefault("version", 1)
        return v


async def _call(request: Request, method: str, path: str, **kwargs):
    """Call Jira and surface its status code instead of a generic 500."""
    try:
        return await authed_jira_request(request, method, path, **kwargs)
    except httpx.HTTPStatusError as e:
        logger.error(
            "Jira comment call failed %s %s: %s", method, path, e.response.text
        )
        raise HTTPException(status_code=e.response.status_code, detail=e.response.text)


@router.get("/{key}/comments")
async def list_comments(
    request: Request,
    key: str,
    start_at: int = Query(default=0, ge=0),
    max_results: int = Query(default=50, ge=1, le=100),
    order: str = Query(default="desc", pattern="^(asc|desc)$"),
):
    """List comments on an issue (newest first by default)."""
    data = await _call(
        request,
        "GET",
        f"/issue/{key}/comment",
        params={
            "startAt": start_at,
            "maxResults": max_results,
            "orderBy": "-created" if order == "desc" else "created",
        },
    )
    data = data or {}
    comments = [_format_comment(c) for c in data.get("comments", [])]
    return {
        "comments": comments,
        "total": data.get("total", len(comments)),
        "startAt": data.get("startAt", start_at),
    }


@router.post("/{key}/comments")
@limiter.limit(get_settings().rate_limit_mutation)
async def add_comment(request: Request, key: str, req: CommentBody):
    """Add a comment (ADF body) to an issue, optionally as a reply to `parent_id`."""
    payload: dict = {"body": req.body_adf}
    if req.parent_id:
        payload["parentId"] = int(req.parent_id)
    data = await _call(request, "POST", f"/issue/{key}/comment", json=payload)
    comment = _format_comment(data or {})
    # Threaded replies aren't in Jira's public API docs; tell the UI if Jira ignored the parent.
    comment["threaded"] = not req.parent_id or comment["parentId"] == req.parent_id
    return comment


@router.put("/{key}/comments/{comment_id}")
@limiter.limit(get_settings().rate_limit_mutation)
async def update_comment(
    request: Request, key: str, req: CommentBody, comment_id: str = COMMENT_ID
):
    """Replace the body of an existing comment."""
    data = await _call(
        request,
        "PUT",
        f"/issue/{key}/comment/{comment_id}",
        json={"body": req.body_adf},
    )
    return _format_comment(data or {})


@router.delete("/{key}/comments/{comment_id}")
@limiter.limit(get_settings().rate_limit_mutation)
async def delete_comment(request: Request, key: str, comment_id: str = COMMENT_ID):
    """Delete a comment."""
    await _call(request, "DELETE", f"/issue/{key}/comment/{comment_id}")
    return {"status": "ok", "key": key, "id": comment_id}
