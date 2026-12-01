"""Application configuration via Pydantic Settings."""

from pydantic_settings import BaseSettings
from functools import lru_cache


class Settings(BaseSettings):
    """App settings loaded from environment / .env file."""

    # Jira Cloud site + API token (Basic Auth) — the only auth method in this fork.
    jira_host: str = ""
    jira_email: str = ""
    jira_api_token: str = ""

    # Rate limiting (per IP, per minute)
    rate_limit_api: str = "60/minute"  # General API endpoints
    rate_limit_search: str = "30/minute"  # Search endpoints (heavier queries)
    rate_limit_mutation: str = "30/minute"  # Write operations (create, update, delete)

    # App
    cors_origins: str = "http://localhost:5173"
    debug: bool = False

    # Built frontend (vite `dist/`) served by the backend itself.
    # Empty → ../frontend/dist relative to the backend package, if it exists.
    frontend_dist: str = ""

    # Local state that must survive restarts (notification read state, push subscriptions).
    # Empty → backend/.state. Never committed.
    state_dir: str = ""

    # VAPID "sub" claim sent to push services (a contact for the push service operator).
    vapid_subject: str = "mailto:taskara@example.com"

    @property
    def site_url(self) -> str:
        """Site root (Jira at /rest/…, Confluence at /wiki/…)."""
        host = self.jira_host.rstrip("/")
        return host if host.startswith("http") else f"https://{host}"

    @property
    def jira_base_url(self) -> str:
        host = self.jira_host.rstrip("/")
        if not host.startswith("http"):
            host = f"https://{host}"
        return f"{host}/rest/api/3"

    @property
    def jira_agile_url(self) -> str:
        host = self.jira_host.rstrip("/")
        if not host.startswith("http"):
            host = f"https://{host}"
        return f"{host}/rest/agile/1.0"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",")]

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8", "extra": "ignore"}


@lru_cache
def get_settings() -> Settings:
    return Settings()
