# Taskara (local fork)

A lightweight browser UI for Jira Cloud, run locally on macOS. Personal fork of
[ALT-F1-OpenClaw/atlassian-jira-ui](https://github.com/ALT-F1-OpenClaw/atlassian-jira-ui) (MIT),
trimmed to a single-user, API-token setup with no Docker.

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
- **Home** — my recent issues, active sprints of the selected project, recent
  projects with server-side search. Sprint dashboard, time tracking, bulk actions,
  command palette (`⌘K`).

Things it deliberately leaves to Jira: workflow screens with required fields, custom
fields, watchers, history, admin.

## Setup

Requires macOS, [uv](https://docs.astral.sh/uv/) and Node 20+.

```bash
# Backend
cd backend
uv venv --python 3.13 .venv
uv pip install --python .venv/bin/python -r requirements.txt
cp .env.example .env        # fill in JIRA_HOST, JIRA_EMAIL, JIRA_API_TOKEN, APP_SECRET_KEY

# Frontend
cd ../frontend
npm ci
npm run build               # served from frontend/dist by the backend

# Run at login (and now)
cd ..
scripts/install-launch-agent.sh
```

API token: <https://id.atlassian.com/manage-profile/security/api-tokens>.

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
- OAuth (multi-user) code from upstream is still present but unused with an API token.

## License

MIT — see [LICENSE](LICENSE). Original work © ALT-F1 SRL.
