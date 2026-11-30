"""Jira API access for routers.

Single-user fork: every call uses the API token from backend/.env (Basic Auth).
Routers go through these wrappers so tests can patch them per module.
"""

from fastapi import HTTPException, Request
import httpx

from .config import get_settings
from .jira_client import jira_request as _jira_request, jira_stream as _jira_stream


def require_credentials() -> None:
    """401 with a useful message when backend/.env has no Jira credentials yet."""
    s = get_settings()
    if not (s.jira_host and s.jira_email and s.jira_api_token):
        raise HTTPException(
            status_code=401,
            detail="Jira is not configured — set JIRA_HOST, JIRA_EMAIL and JIRA_API_TOKEN in Settings.",
        )


async def authed_jira_request(
    request: Request,
    method: str,
    path: str,
    *,
    base: str | None = None,
    params: dict | None = None,
    json: dict | None = None,
) -> dict | list | None:
    """Jira API request with the configured API token."""
    require_credentials()
    return await _jira_request(method, path, base=base, params=params, json=json)


async def authed_jira_stream(request: Request, path: str) -> httpx.Response:
    """Streaming GET (attachments) with the configured API token. Caller must aclose()."""
    require_credentials()
    return await _jira_stream(path)
