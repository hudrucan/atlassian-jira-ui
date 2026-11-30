"""Attachment proxy + issue attachment metadata tests."""

import httpx
import pytest
from unittest.mock import patch, AsyncMock

PATCH_STREAM = "app.routers.attachments.authed_jira_stream"


def _upstream(
    status=200,
    content=b"bytes",
    content_type="image/png",
    disposition='inline; filename="shot.png"',
):
    headers = {"content-type": content_type}
    if disposition:
        headers["content-disposition"] = disposition
    return httpx.Response(status, headers=headers, content=content)


@pytest.mark.asyncio
async def test_image_is_served_inline(client):
    """Given a PNG attachment, when GET content, then bytes are streamed inline with nosniff + sandbox CSP."""
    with patch(PATCH_STREAM, new_callable=AsyncMock, return_value=_upstream()) as mock:
        resp = await client.get("/api/attachments/123/content")

    assert resp.status_code == 200
    assert resp.content == b"bytes"
    assert resp.headers["content-type"] == "image/png"
    assert resp.headers["content-disposition"].startswith("inline;")
    assert 'filename="shot.png"' in resp.headers["content-disposition"]
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in resp.headers["content-security-policy"]
    assert mock.call_args.args[1] == "/attachment/content/123"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "mime", ["text/html", "image/svg+xml", "application/javascript"]
)
async def test_active_content_is_forced_to_download(client, mime):
    """Given an attachment that could run script, when GET content, then it is an octet-stream download."""
    with patch(
        PATCH_STREAM,
        new_callable=AsyncMock,
        return_value=_upstream(
            content_type=mime, disposition='attachment; filename="x"'
        ),
    ):
        resp = await client.get("/api/attachments/123/content")

    assert resp.status_code == 200
    assert resp.headers["content-type"] == "application/octet-stream"
    assert resp.headers["content-disposition"].startswith("attachment;")
    assert "sandbox" in resp.headers["content-security-policy"]


@pytest.mark.asyncio
async def test_download_flag_forces_attachment(client):
    """Given ?download=1 on an image, when GET content, then it is served as a download."""
    with patch(PATCH_STREAM, new_callable=AsyncMock, return_value=_upstream()):
        resp = await client.get(
            "/api/attachments/123/content", params={"download": "1"}
        )

    assert resp.headers["content-disposition"].startswith("attachment;")


@pytest.mark.asyncio
async def test_pdf_inline_without_sandbox(client):
    """Given a PDF, when GET content, then it is inline and not sandboxed (Chrome's viewer needs that)."""
    with patch(
        PATCH_STREAM,
        new_callable=AsyncMock,
        return_value=_upstream(content_type="application/pdf", disposition=None),
    ):
        resp = await client.get("/api/attachments/9/content")

    assert resp.headers["content-type"] == "application/pdf"
    assert resp.headers["content-disposition"].startswith("inline;")
    assert 'filename="attachment-9"' in resp.headers["content-disposition"]
    assert "content-security-policy" not in resp.headers


@pytest.mark.asyncio
async def test_unicode_filename_is_rfc5987_encoded(client):
    """Given a non-ASCII filename upstream, when GET content, then filename* carries it UTF-8 encoded."""
    up = _upstream(disposition="inline; filename*=UTF-8''%E1%BA%A3nh.png")
    with patch(PATCH_STREAM, new_callable=AsyncMock, return_value=up):
        resp = await client.get("/api/attachments/1/content")

    assert "filename*=UTF-8''%E1%BA%A3nh.png" in resp.headers["content-disposition"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "upstream_status,expected", [(404, 404), (403, 403), (500, 502)]
)
async def test_upstream_errors(client, upstream_status, expected):
    """Given Jira fails, when GET content, then a matching (or 502) error is returned."""
    with patch(
        PATCH_STREAM,
        new_callable=AsyncMock,
        return_value=_upstream(status=upstream_status),
    ):
        resp = await client.get("/api/attachments/1/content")

    assert resp.status_code == expected


@pytest.mark.asyncio
async def test_thumbnail_route(client):
    """Given an attachment, when GET thumbnail, then the Jira thumbnail endpoint is proxied."""
    with patch(PATCH_STREAM, new_callable=AsyncMock, return_value=_upstream()) as mock:
        resp = await client.get("/api/attachments/55/thumbnail")

    assert resp.status_code == 200
    assert mock.call_args.args[1] == "/attachment/thumbnail/55"


@pytest.mark.asyncio
async def test_attachment_id_must_be_numeric(client):
    """Given a path-traversal-ish id, when GET content, then 422 and Jira is not called."""
    with patch(PATCH_STREAM, new_callable=AsyncMock) as mock:
        resp = await client.get("/api/attachments/..%2Fmyself/content")

    assert resp.status_code in (404, 422)
    mock.assert_not_called()


@pytest.mark.asyncio
async def test_issue_detail_includes_attachments_and_comment_count(client):
    """Given Jira returns attachment + comment fields, when GET issue, then they are normalized."""
    jira_issue = {
        "id": "1",
        "key": "PROJ-1",
        "fields": {
            "summary": "s",
            "status": {"name": "To Do", "statusCategory": {"key": "new"}},
            "attachment": [
                {
                    "id": 777,
                    "filename": "log.txt",
                    "mimeType": "text/plain",
                    "size": 42,
                    "created": "2026-11-01T10:00:00.000+0000",
                    "author": {
                        "accountId": "u1",
                        "displayName": "Alice",
                        "avatarUrls": {},
                    },
                    "thumbnail": "https://x/thumb",
                }
            ],
            "comment": {"total": 3, "comments": []},
        },
        "transitions": [],
    }
    with patch(
        "app.routers.issues.authed_jira_request",
        new_callable=AsyncMock,
        return_value=jira_issue,
    ):
        resp = await client.get("/api/issues/PROJ-1")

    data = resp.json()
    assert data["commentCount"] == 3
    assert data["attachments"] == [
        {
            "id": "777",
            "filename": "log.txt",
            "mimeType": "text/plain",
            "size": 42,
            "created": "2026-11-01T10:00:00.000+0000",
            "author": {"accountId": "u1", "displayName": "Alice", "avatarUrl": ""},
            "hasThumbnail": True,
        }
    ]
