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


# ── Uploads (paste/drop into comments) ──

JIRA_CREATED = [{"id": 901, "filename": "shot.png", "mimeType": "image/png", "size": 5, "created": "2026-11-30T10:00:00.000+0000", "author": None, "thumbnail": "x"}]


@pytest.mark.asyncio
async def test_upload_returns_attachments_with_media_id(client):
    """Given files, when POST attachments, then Jira receives them and each result has its media id."""
    with patch("app.routers.attachments.jira_upload_attachments", new_callable=AsyncMock, return_value=JIRA_CREATED) as up, \
         patch("app.routers.attachments.jira_media_id", new_callable=AsyncMock, return_value="3dde4b8f-77a5-4628-8fe7-34ad74696269"):
        resp = await client.post(
            "/api/issues/BAH-1/attachments",
            files=[("files", ("../../etc/shot.png", b"bytes", "image/png"))],
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body[0]["id"] == "901" and body[0]["filename"] == "shot.png"
    assert body[0]["mediaId"] == "3dde4b8f-77a5-4628-8fe7-34ad74696269"
    issue_key, files = up.call_args.args
    assert issue_key == "BAH-1"
    assert files == [("shot.png", b"bytes", "image/png")]  # path components stripped


@pytest.mark.asyncio
async def test_upload_media_id_failure_is_not_fatal(client):
    """Given the media id lookup fails, then the upload still succeeds with mediaId null."""
    with patch("app.routers.attachments.jira_upload_attachments", new_callable=AsyncMock, return_value=JIRA_CREATED), \
         patch("app.routers.attachments.jira_media_id", new_callable=AsyncMock, side_effect=httpx.ConnectError("x")):
        resp = await client.post("/api/issues/BAH-1/attachments", files=[("files", ("a.png", b"x", "image/png"))])

    assert resp.status_code == 200
    assert resp.json()[0]["mediaId"] is None


@pytest.mark.asyncio
async def test_upload_rejects_oversized_file(client, monkeypatch):
    monkeypatch.setattr("app.routers.attachments.MAX_UPLOAD_BYTES", 3)
    with patch("app.routers.attachments.jira_upload_attachments", new_callable=AsyncMock) as up:
        resp = await client.post("/api/issues/BAH-1/attachments", files=[("files", ("big.bin", b"12345", "application/octet-stream"))])

    assert resp.status_code == 413
    up.assert_not_called()


@pytest.mark.asyncio
async def test_upload_rejects_bad_issue_key(client):
    with patch("app.routers.attachments.jira_upload_attachments", new_callable=AsyncMock) as up:
        traversal = await client.post("/api/issues/..%2Fx/attachments", files=[("files", ("a.png", b"x", "image/png"))])
        malformed = await client.post("/api/issues/BAH-1%20OR%201/attachments", files=[("files", ("a.png", b"x", "image/png"))])

    assert traversal.status_code in (404, 405, 422)
    assert malformed.status_code == 422
    up.assert_not_called()


@pytest.mark.asyncio
async def test_upload_surfaces_jira_errors(client):
    err = httpx.HTTPStatusError("x", request=httpx.Request("POST", "https://x"), response=httpx.Response(403, text="no permission"))
    with patch("app.routers.attachments.jira_upload_attachments", new_callable=AsyncMock, side_effect=err):
        resp = await client.post("/api/issues/BAH-1/attachments", files=[("files", ("a.png", b"x", "image/png"))])

    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_jira_upload_sends_multipart_with_xsrf_header():
    """The Jira call must be multipart (not the client's JSON default) and carry X-Atlassian-Token."""
    from app import jira_client

    sent = {}

    async def fake_send(req, **kw):
        sent["req"] = req
        return httpx.Response(200, json=JIRA_CREATED, request=req)

    fake = AsyncMock()
    fake.send = fake_send
    with patch("app.jira_client.get_client", new_callable=AsyncMock, return_value=fake):
        out = await jira_client.jira_upload_attachments("BAH-1", [("a.png", b"x", "image/png")])

    req = sent["req"]
    assert out == JIRA_CREATED
    assert req.url.path.endswith("/rest/api/3/issue/BAH-1/attachments")
    assert req.headers["content-type"].startswith("multipart/form-data; boundary=")
    assert req.headers["x-atlassian-token"] == "no-check"
    assert req.headers["authorization"].startswith("Basic ")


@pytest.mark.asyncio
async def test_jira_media_id_parses_redirect():
    from app import jira_client

    fake = AsyncMock()
    fake.get = AsyncMock(return_value=httpx.Response(303, headers={"location": "https://api.media.atlassian.com/file/3dde4b8f-77a5-4628-8fe7-34ad74696269/binary?token=t"}))
    with patch("app.jira_client.get_client", new_callable=AsyncMock, return_value=fake):
        assert await jira_client.jira_media_id("901") == "3dde4b8f-77a5-4628-8fe7-34ad74696269"

    fake.get = AsyncMock(return_value=httpx.Response(200))
    with patch("app.jira_client.get_client", new_callable=AsyncMock, return_value=fake):
        assert await jira_client.jira_media_id("901") is None
