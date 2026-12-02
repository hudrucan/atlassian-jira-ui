"""Shared fixtures for backend tests."""

import os
import pytest
import pytest_asyncio
from unittest.mock import AsyncMock, patch

# Force dummy credentials before importing app — never inherit real ones exported by the shell.
os.environ["JIRA_HOST"] = "https://test.atlassian.net"
os.environ["JIRA_EMAIL"] = "test@test.com"
os.environ["JIRA_API_TOKEN"] = "test-token"

from httpx import AsyncClient, ASGITransport
from app.main import app
from app.config import get_settings


@pytest.fixture(autouse=True)
def _clear_settings_cache():
    """Clear the lru_cache so env overrides take effect."""
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture
def mock_jira():
    """Patch jira_request to return mock data without hitting Jira."""
    with patch("app.jira_client.jira_request", new_callable=AsyncMock) as mock:
        yield mock


@pytest_asyncio.fixture
async def client():
    """Async test client for the FastAPI app."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.fixture(autouse=True)
def _clear_priority_cache():
    """Priorities are cached per process; start every test without them."""
    from app.routers import priorities
    priorities._list_cache = None
    yield
    priorities._list_cache = None


@pytest.fixture(autouse=True)
def _clear_ttl_cache():
    """Board setup and the project list are cached per process; start every test without them."""
    from app import ttl_cache
    ttl_cache.invalidate()
    yield
    ttl_cache.invalidate()


@pytest.fixture(autouse=True)
def _clear_icon_cache():
    """Proxied icon bytes are cached per process; start every test without them."""
    from app import icons
    icons._icons.clear()
    yield
    icons._icons.clear()


@pytest.fixture(autouse=True)
def _temp_state_dir(tmp_path, monkeypatch):
    """Local state files (read state, push subscriptions) go to a per-test temp dir."""
    monkeypatch.setenv("STATE_DIR", str(tmp_path / "state"))
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture(autouse=True)
def _no_confluence_activity():
    """Notification tests are about Jira unless they say otherwise: Confluence answers empty."""
    with patch("app.confluence_activity.authed_jira_request", new_callable=AsyncMock, return_value={"results": []}) as mock:
        yield mock


@pytest.fixture(autouse=True)
def _clear_notification_caches():
    """The bell's page cache and my account id are per process; start every test without them."""
    from app.routers import notifications
    notifications._cache.clear()
    notifications._me.clear()
    yield
    notifications._cache.clear()
    notifications._me.clear()


@pytest.fixture(autouse=True)
def _no_epic_colors():
    """Boards don't look up epic colours unless a test says so (and the cache starts empty)."""
    from app import epic_colors
    epic_colors.clear()
    with patch("app.epic_colors.authed_jira_request", new_callable=AsyncMock, return_value=[]) as mock:
        yield mock
    epic_colors.clear()
