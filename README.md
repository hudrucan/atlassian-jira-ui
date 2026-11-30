<p align="center"><img src="frontend/public/icon.svg" width="72" alt="Taskara logo" /></p>

# Taskara (local fork)

A lightweight browser UI for Jira Cloud, run locally on macOS. Personal fork of
[ALT-F1-OpenClaw/atlassian-jira-ui](https://github.com/ALT-F1-OpenClaw/atlassian-jira-ui) (MIT),
trimmed to a single user authenticated with a Jira API token: no OAuth, no login screen,
no Docker.

One `uvicorn` process serves the FastAPI backend and the built React frontend on
`http://localhost:5173`, started at login by a LaunchAgent.

## What it does

- **Board** — the team's real Jira board columns (board filter + sub-filter, Backlog
  hidden, Done limited to the last 14 days), swimlanes by epic/parent, assignee or
  priority; drag-and-drop uses the transition that lands in the target column.
- **List** — sortable, single-line table; filters for type, status and assignee
  (incl. *Me* / *Unassigned*); saved filters; view and filters survive a refresh.
- **Issue panel** — description and comments with a rich-text editor that keeps
  mentions, images and tables intact; `@` mentions with suggestions; threaded replies;
  paste, drop or pick files to attach (embedded so they render in Jira too);
  attachments; parent, child issues with progress, and issue links.
- **Home** — my recent issues, the last five Confluence pages I viewed, active sprints of the
  selected project, recent projects with server-side search. Time tracking, bulk actions,
  a search palette (header Search button).
- **Notifications** — a bell with your unread count, built from Jira activity on issues you're
  assigned to, reported or watch (last 14 days): @mentions, replies, comments, assignments,
  status changes and other updates by others. *Direct* vs *All*, unread-only, mark all read,
  loads 20 at a time as you scroll; clicking one opens the issue and scrolls to the comment.
  (Atlassian's own notification inbox isn't available to API tokens, so @mentions on issues
  you don't watch are not picked up.)
- **Confluence (read-only)** — recently viewed pages and search (loaded as you scroll), and a
  page reader with images, tables and smart links; macros show a placeholder. Links to Jira
  issues or Confluence pages — in descriptions, comments, pages, and an issue's "Confluence
  pages" — open inside Taskara (⌘/Ctrl-click still opens a new tab).
- **Navigation** — the URL tracks the view, project and open issue (`/board?issue=ABC-12`),
  so browser Back/Forward, refresh and bookmarks work.

Things it deliberately leaves to Jira: workflow screens with required fields, custom
fields, watchers, history, admin.

## Setup

Requires macOS, [uv](https://docs.astral.sh/uv/) and Node 20+.

```bash
# Backend
cd backend
uv venv --python 3.13 .venv
uv pip install --python .venv/bin/python -r requirements.txt
cp .env.example .env        # fill in JIRA_HOST, JIRA_EMAIL, JIRA_API_TOKEN

# Frontend
cd ../frontend
npm ci
npm run build               # served from frontend/dist by the backend

# Run at login (and now)
cd ..
scripts/install-launch-agent.sh
```

API token: <https://id.atlassian.com/manage-profile/security/api-tokens>. The connection can
also be edited later in the app under **Settings** (it rewrites `backend/.env`); until it is
set, the app only shows a "Connect to Jira" screen.

## Day to day

| Task | Command |
|---|---|
| Open | <http://localhost:5173> |
| Logs | `~/Library/Logs/taskara.log` |
| Frontend change | `cd frontend && npm run build`, then hard-reload (⌘⇧R) |
| Backend change | `launchctl kickstart -k gui/$(id -u)/local.taskara` |
| Run in a terminal instead | `scripts/start-local.sh` |
| Uninstall the LaunchAgent | `scripts/install-launch-agent.sh uninstall` |
| Tests | `cd backend && .venv/bin/python -m pytest tests/` · `cd frontend && npm test` |

The app is a PWA: after a frontend build, open tabs keep the old version until a hard
reload.

## Notes

- **TLS inspection** (e.g. Cloudflare Gateway/WARP): `start-local.sh` builds the CA
  bundle from the macOS keychains, so whatever the Mac trusts, the backend trusts.
- **Network exposure**: the server listens on `0.0.0.0:5173` without login and acts with
  your Jira token. Anyone on the same network can use it; reinstall with
  `HOST=127.0.0.1 scripts/install-launch-agent.sh` to keep it to this Mac.
- **Auth**: every Jira call uses the API token from `backend/.env` (Basic Auth). Upstream's
  OAuth/multi-user login has been removed; leftover `ATLASSIAN_*`, `AUTH_*` or
  `APP_SECRET_KEY` lines in an old `.env` are ignored.
- **Environment wins over `.env`**: if your shell exports `JIRA_HOST` / `JIRA_EMAIL` /
  `JIRA_API_TOKEN`, `scripts/start-local.sh` uses those instead of `.env` (the LaunchAgent
  doesn't inherit your shell, so it always reads `.env`).

## License

MIT — see [LICENSE](LICENSE). Original work © ALT-F1 SRL.
