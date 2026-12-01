# CLAUDE.md

Personal fork of Taskara (Jira Cloud UI), run natively on one Mac. Single user, Jira API token,
no Docker. Remotes: `origin` = github.com/hudrucan/atlassian-jira-ui (public), `upstream` = ALT-F1-OpenClaw.
See README.md for setup and day-to-day commands.

## Layout

- `backend/` — FastAPI (Python 3.13, `.venv` via uv). `app/main.py` registers routers and, last,
  mounts the built SPA (`app/spa.py`). Jira calls go through `app/deps.py` (`authed_jira_request`,
  `authed_jira_stream`, `require_credentials`) → `app/jira_client.py`. Every outgoing call is counted
  (`app/metrics.py`, `GET /api/metrics`) — check it after changes that add requests or polling.
  Confluence activity for the bell is `app/confluence_activity.py` (one CQL per window, fails soft).
  `app/notify_watch.py` is the only background Jira poller (runs while a notification stream is open);
  local state that must survive restarts goes through `app/state_store.py` (`backend/.state/`, gitignored).
  Web Push is `app/webpush.py` (VAPID + RFC 8291 on `cryptography`, no pywebpush) and `routers/push.py`;
  the service worker loads `frontend/public/push-sw.js` via workbox `importScripts`. Auth is the API token from
  `backend/.env` only — no OAuth, sessions or login (removed from upstream; don't reintroduce).
- `frontend/` — React 19 + Vite + Tailwind 4 + TanStack Query + TipTap. Built to `frontend/dist`,
  served by the backend on :5173. `src/App.tsx` is only the shell; code lives in `src/types.ts`,
  `src/lib/` (api, router, links, users, storage, offline, hooks, queryCache, refresh), `src/components/ui/`, `src/components/editor/` (ADF,
  TipTap editor) and `src/features/<area>/`. Specs sit next to their feature (`*.test.tsx`) and
  render `<App />`; shared setup/fixtures/fetch mock/helpers are in `src/test/`.
- `scripts/start-local.sh`, `scripts/install-launch-agent.sh` — run natively / LaunchAgent `local.taskara`.

## Commands

```bash
cd backend && .venv/bin/python -m pytest tests/ -q        # backend tests
cd frontend && npm run typecheck && npm test             # typecheck (app + specs) + unit tests
cd frontend && npm run build                              # rebuild the served frontend
launchctl kickstart -k gui/$(id -u)/local.taskara         # restart backend after Python changes
```

## Conventions

- Conventional commits (`feat:`, `fix:`, `chore:`, `style:`). Commit after each finished part on
  `feature/native-local-fork`, fast-forward `main` to it, push `main` to `origin` when asked.
  The repo is public: never commit `backend/.env`, CA bundles or anything account-specific.
- Tests: BDD-style names ("Given … then …"). Backend mocks Jira by patching
  `app.routers.<module>.authed_jira_request`; frontend mocks `globalThis.fetch` (`setupFetchMock`),
  read calls with `fetchCalls()` / `fetchMock()` from `src/test/utils`.
- User input that reaches JQL must go through `jql_str` / `assignee_jql` (`routers/issues.py`).
- Attachment bytes are proxied; only passive types render inline (`routers/attachments.py`).
- Rich text: ADF ↔ TipTap conversion keeps unsupported nodes as preserved atoms — never drop
  content on save.
- UI icons are inline SVG (`Icon`), not emoji.
- Import the editor from `components/editor/LazyRichTextEditor` (TipTap loads on first use, not
  with the app); `AdfRenderer` has no TipTap dependency and stays eager.

## Local gotchas

- Formatter hooks: `.prettierignore` (root, `frontend/`, `backend/`) and `ruff.toml` are local-only
  (in `.git/info/exclude`) to stop editor/agent hooks reformatting upstream files. Keep them.
- TLS: corporate TLS inspection → `start-local.sh` builds the CA bundle from the macOS keychains.
- After a frontend build the PWA service worker keeps old JS until a hard reload.
