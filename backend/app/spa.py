"""Serve the built frontend (vite `dist/`) from the backend — no nginx needed."""

import logging
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

logger = logging.getLogger(__name__)

# Never shadow backend routes with the SPA fallback.
_BACKEND_PREFIXES = ("api", "auth", "docs", "redoc", "openapi.json")
_NO_CACHE = {"Cache-Control": "no-cache"}


def resolve_dist(configured: str) -> Path:
    if configured:
        return Path(configured).expanduser().resolve()
    return (Path(__file__).resolve().parents[2] / "frontend" / "dist").resolve()


def mount_frontend(app: FastAPI, dist: Path) -> bool:
    """Mount `dist` with an SPA fallback. Returns False (and does nothing) if not built."""
    index = dist / "index.html"
    if not index.is_file():
        logger.warning("Frontend not built (%s missing) — serving API only", index)
        return False

    assets = dist / "assets"
    if assets.is_dir():
        # Hashed filenames → safe to cache aggressively (StaticFiles sets ETag/Last-Modified).
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa(full_path: str):
        if full_path.split("/", 1)[0] in _BACKEND_PREFIXES:
            raise HTTPException(status_code=404)
        if full_path:
            candidate = (dist / full_path).resolve()
            if candidate.is_file() and candidate.is_relative_to(dist):
                # sw.js / manifest / icons: revalidate so app updates are picked up.
                return FileResponse(candidate, headers=_NO_CACHE)
        return FileResponse(index, headers=_NO_CACHE)

    logger.info("Serving frontend from %s", dist)
    return True
