"""Frontend (SPA) serving tests."""

import pytest
from fastapi import FastAPI
from httpx import AsyncClient, ASGITransport
from app.spa import mount_frontend


def _build_dist(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets" / "index-abc.js").write_text("console.log(1)")
    (tmp_path / "sw.js").write_text("// sw")
    (tmp_path.parent / "secret.txt").write_text("nope")
    return tmp_path


async def _client(app):
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.mark.asyncio
async def test_serves_index_assets_and_spa_fallback(tmp_path):
    """Given a built dist, then /, deep links, assets and root files are served."""
    app = FastAPI()
    assert mount_frontend(app, _build_dist(tmp_path)) is True

    async with await _client(app) as c:
        root = await c.get("/")
        deep = await c.get("/board/PROJ")
        asset = await c.get("/assets/index-abc.js")
        sw = await c.get("/sw.js")

    assert root.text == "<html>app</html>"
    assert root.headers["cache-control"] == "no-cache"
    assert deep.text == "<html>app</html>"
    assert asset.text == "console.log(1)"
    assert sw.text == "// sw"
    assert sw.headers["cache-control"] == "no-cache"


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/api/nope", "/auth/nope", "/api"])
async def test_backend_prefixes_are_not_swallowed(tmp_path, path):
    """Given an unknown /api or /auth path, then 404 instead of index.html."""
    app = FastAPI()
    mount_frontend(app, _build_dist(tmp_path))

    async with await _client(app) as c:
        resp = await c.get(path)

    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_no_path_traversal_outside_dist(tmp_path):
    """Given ../ in the path, then files outside dist are never served."""
    dist = tmp_path / "dist"
    dist.mkdir()
    app = FastAPI()
    mount_frontend(app, _build_dist(dist))

    async with await _client(app) as c:
        resp = await c.get("/..%2Fsecret.txt")

    assert "nope" not in resp.text


def test_missing_build_serves_api_only(tmp_path):
    """Given no index.html, then nothing is mounted."""
    app = FastAPI()
    assert mount_frontend(app, tmp_path) is False
    assert not any(getattr(r, "path", "") == "/{full_path:path}" for r in app.routes)
