"""API-token-only auth: no OAuth/login surface, clear errors when unconfigured."""

import pytest

from app.config import Settings


def test_old_env_keys_are_ignored(tmp_path, monkeypatch):
    """Given a .env that still has removed OAuth/session keys, then settings still load."""
    env = tmp_path / ".env"
    env.write_text(
        "JIRA_HOST=https://x.atlassian.net\nJIRA_EMAIL=a@b.c\nJIRA_API_TOKEN=t\n"
        "ATLASSIAN_CLIENT_ID=id\nAUTH_OAUTH_ENABLED=true\nAPP_SECRET_KEY=s\nREDIS_URL=\n"
    )
    for key in ("JIRA_HOST", "JIRA_EMAIL", "JIRA_API_TOKEN"):
        monkeypatch.delenv(key, raising=False)
    s = Settings(_env_file=env)
    assert s.jira_api_token == "t"
    assert not hasattr(s, "atlassian_client_id")


@pytest.mark.asyncio
async def test_auth_routes_are_gone(client):
    """Given the OAuth router was removed, then /auth/* is not an API anymore."""
    resp = await client.get("/auth/me")
    assert resp.status_code != 200 or "authenticated" not in resp.text


@pytest.mark.asyncio
async def test_settings_view_has_no_oauth_fields(client):
    """Given the settings endpoint, then it exposes only the API-token connection."""
    data = (await client.get("/api/settings")).json()
    assert data["configured"] is True
    assert not any("oauth" in k or "atlassian_client" in k or "auth_" in k for k in data)


@pytest.mark.asyncio
async def test_missing_credentials_give_a_clear_401(client, monkeypatch):
    """Given no API token configured, when calling Jira-backed routes, then 401 explains what to set."""
    monkeypatch.setenv("JIRA_API_TOKEN", "")
    resp = await client.get("/api/projects")
    assert resp.status_code == 401
    assert "JIRA_API_TOKEN" in resp.json()["detail"]
