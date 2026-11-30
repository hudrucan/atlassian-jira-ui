# CLAUDE.md

Personal, local-only fork of Taskara (Jira Cloud UI). Single user, Jira API token, no Docker.
See README.md for setup and day-to-day commands.

## Layout

- `backend/` — FastAPI (Python 3.13, `.venv` via uv). `app/main.py` registers routers and, last,
  mounts the built SPA (`app/spa.py`). Jira calls go through `app/deps.py` (`authed_jira_request`,
  `authed_jira_stream`, `resolve_fresh_auth`) → `app/jira_client.py`.
- `frontend/` — React 19 + Vite + Tailwind 4 + TanStack Query + TipTap. Built to `frontend/dist`,
  served by the backend on :5173.
- `scripts/start-local.sh`, `scripts/install-launch-agent.sh` — run natively / LaunchAgent `local.taskara`.

## Commands

```bash
cd backend && .venv/bin/python -m pytest tests/ -q        # backend tests
cd frontend && npx tsc --noEmit && npm test               # typecheck + unit tests
cd frontend && npm run build                              # rebuild the served frontend
launchctl kickstart -k gui/$(id -u)/local.taskara         # restart backend after Python changes
```

## Conventions

- Conventional commits (`feat:`, `fix:`, `chore:`, `style:`). Commit locally after each finished
  part; this fork is never pushed.
- Tests: BDD-style names ("Given … then …"). Backend mocks Jira by patching
  `app.routers.<module>.authed_jira_request`; frontend mocks `global.fetch` (`setupFetchMock`).
- User input that reaches JQL must go through `jql_str` / `assignee_jql` (`routers/issues.py`).
- Attachment bytes are proxied; only passive types render inline (`routers/attachments.py`).
- Rich text: ADF ↔ TipTap conversion keeps unsupported nodes as preserved atoms — never drop
  content on save.
- UI icons are inline SVG (`Icon`), not emoji.

## Local gotchas

- Formatter hooks: `.prettierignore` (root, `frontend/`, `backend/`) and `ruff.toml` are local-only
  (in `.git/info/exclude`) to stop editor/agent hooks reformatting upstream files. Keep them.
- TLS: corporate TLS inspection → `start-local.sh` builds the CA bundle from the macOS keychains.
- After a frontend build the PWA service worker keeps old JS until a hard reload.
