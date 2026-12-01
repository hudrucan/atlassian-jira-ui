"""Async Jira API client with rate-limit retry."""

import asyncio
import logging
import re
import time
import httpx
from base64 import b64encode
from . import metrics
from .config import get_settings

logger = logging.getLogger(__name__)

_client: httpx.AsyncClient | None = None


def _auth_header() -> str:
    s = get_settings()
    token = b64encode(f"{s.jira_email}:{s.jira_api_token}".encode()).decode()
    return f"Basic {token}"


async def _mark_start(request: httpx.Request) -> None:
    request.extensions["taskara_started"] = time.monotonic()


async def _record(response: httpx.Response) -> None:
    started = response.request.extensions.get("taskara_started")
    ms = (time.monotonic() - started) * 1000 if started else 0.0
    metrics.record(response.request.method, response.request.url.path, response.status_code, ms)


async def get_client() -> httpx.AsyncClient:
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(
            timeout=30.0,
            event_hooks={"request": [_mark_start], "response": [_record]},
            headers={
                "Authorization": _auth_header(),
                "Accept": "application/json",
                "Content-Type": "application/json",
            },
        )
    return _client


async def jira_request(
    method: str,
    path: str,
    *,
    base: str | None = None,
    params: dict | None = None,
    json: dict | None = None,
    retries: int = 3,
) -> dict | list | None:
    """Make an authenticated Jira API request with rate-limit retry.

    Args:
        method: HTTP method (GET, POST, PUT, PATCH, DELETE)
        path: API path (e.g. /search/jql)
        base: Override base URL (default: REST API v3; 'agile' for the Agile API; 'site' for a
            path from the site root, e.g. /wiki/api/v2/… for Confluence)
        params: Query parameters
        json: JSON body
        retries: Max retry attempts on 429
    """
    s = get_settings()

    prefix = {"agile": s.jira_agile_url, "site": s.site_url}.get(base or "", s.jira_base_url)
    url = f"{prefix}{path}"

    client = await get_client()

    for attempt in range(1, retries + 1):
        response = await client.request(method, url, params=params, json=json)

        if response.status_code == 429:
            retry_after = int(response.headers.get("retry-after", "5"))
            backoff = retry_after * attempt
            if attempt < retries:
                await asyncio.sleep(backoff)
                continue

        if response.status_code == 204:
            return None

        if response.status_code >= 400:
            body = response.text
            logger.error(
                "Jira API error %s %s: %s %s", method, path, response.status_code, body
            )
            raise httpx.HTTPStatusError(
                f"Jira API error {response.status_code}: {body}",
                request=response.request,
                response=response,
            )
        return response.json()

    return None


SITE_ROOT_PREFIXES = ("/wiki/", "/images/", "/rest/")


async def jira_stream(path: str) -> httpx.Response:
    """Open a streaming GET against a Jira REST v3 path (e.g. attachment content).

    Follows redirects (Jira hands attachment bytes off to the media service; httpx
    drops the Authorization header on cross-origin redirects). The caller owns the
    returned response and must ``aclose()`` it.
    """
    s = get_settings()
    # /wiki/… (Confluence), /images/… and /rest/… (icons) are site-root paths; the rest is Jira REST v3.
    url = f"{s.site_url}{path}" if path.startswith(SITE_ROOT_PREFIXES) else f"{s.jira_base_url}{path}"
    client = await get_client()
    req = client.build_request("GET", url, headers={"Accept": "*/*"})
    return await client.send(req, stream=True, follow_redirects=True)


def _api_url(path: str) -> tuple[str, dict]:
    return f"{get_settings().jira_base_url}{path}", {"Authorization": _auth_header()}


async def jira_upload_attachments(
    issue_key: str,
    files: list[tuple[str, bytes, str]],
) -> list[dict]:
    """Attach files (name, bytes, content type) to an issue; returns Jira's attachment objects."""
    url, headers = _api_url(f"/issue/{issue_key}/attachments")
    # Built standalone so the shared client's JSON Content-Type can't clobber the multipart boundary.
    req = httpx.Request(
        "POST",
        url,
        headers={**headers, "Accept": "application/json", "X-Atlassian-Token": "no-check"},
        files=[("file", f) for f in files],
    )
    client = await get_client()
    response = await client.send(req)
    if response.status_code >= 400:
        logger.error("Jira attachment upload failed %s: %s", response.status_code, response.text)
        raise httpx.HTTPStatusError(
            f"Jira API error {response.status_code}: {response.text}",
            request=req,
            response=response,
        )
    return response.json()


async def jira_media_id(attachment_id: str) -> str | None:
    """Media Services file id of an attachment, needed to embed it in ADF (media nodes).

    Jira's REST API doesn't return it, but the content endpoint redirects to
    api.media.atlassian.com/file/<id>/binary — the same id Jira's editor writes into comments.
    """
    url, headers = _api_url(f"/attachment/content/{attachment_id}")
    client = await get_client()
    response = await client.get(url, headers={**headers, "Accept": "*/*"}, follow_redirects=False)
    match = re.search(r"/file/([0-9a-fA-F-]{36})/", response.headers.get("location", ""))
    return match.group(1) if match else None


async def close_client():
    global _client
    if _client and not _client.is_closed:
        await _client.aclose()
        _client = None
