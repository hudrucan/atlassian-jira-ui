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
- **List** — sortable, single-line table that loads 50 more issues as you scroll; filters for
  type, status and assignee (incl. *Me* / *Unassigned*); view and filters survive a refresh. Bulk move/assign/priority,
  where *Move to…* offers only statuses the selected issues' workflows can reach.
- **Statuses, priorities and types** come from Jira: statuses are coloured by category,
  priorities and issue types use Jira's own icons (custom ones too), and Create lists the
  project's issue types.
- **Issue panel** — description (read-only and collapsible until you click *Edit*) and
  comments with a rich-text editor that keeps mentions, images and tables intact; `@` mentions
  with suggestions; threaded replies; paste, drop or pick files to attach (embedded so they
  render in Jira too); attachments open in an in-app viewer; assignee search by name with
  *Assign to me* on top; parent, child issues with progress, and issue links; logged vs
  estimated time and the work log (read-only — log work in Jira). With **Agent runs** on (Settings, off by default) a timeline reads
  the automation bot's comments: current step, run and PR links up top, then each step (repeats folded) with
  its branch (copy), tasks, QA summary, exception reason and every test with why it failed. Also
  days in the current status, the due date warning and who has worked on it.
- **Home: My work** — what's assigned to you across every project: counts per workflow step
  (Doing, Review, Waiting PO, Release, To do, Done this week; click one to focus the lists), *Needs
  you* (unread direct notifications), then in progress grouped by status beside to do, and done this
  week (folded). Each row shows its agent-run step (if turned on), due date, days in
  its status and who has worked on it. Work untouched for 90 days is left out. The list is one Jira
  search; days-in-status and people come from one background call (cached). Below it, the last
  five Confluence pages you viewed.
- **Notifications** — a bell with your unread count, built from Jira activity on issues you're
  assigned to, reported or watch (last 14 days), updated live: while a tab is open the backend
  checks Jira every 30s (5 min outside 8:00–20:00 Mon–Fri) with one tiny query and streams new
  activity and read-state changes to every open tab: @mentions, replies, comments, assignments,
  status changes and other updates by others. *Direct* vs *All*, unread-only, mark all read (read
  state is kept by the backend in `backend/.state/`, so every device agrees);
  older activity is fetched from Jira only as you scroll (a couple of days at a time), with an
  end marker; clicking one opens the issue and scrolls to the comment.
  @mentions in comments are picked up on any issue, watched or not. Confluence too: mentions
  (pages and comments), replies to your comments and comments on your pages are *Direct*; comments
  and edits on pages you watch show under *All*; clicking opens the page in the reader.
  (Atlassian's own notification inbox isn't available to API tokens, so mentions in Jira issue
  descriptions aren't picked up.)
- **Push notifications** — *Settings → Push notifications → Turn on for this device* (per
  browser/device). New *direct* activity (mentions, replies, assignments, comments on your
  issues) is pushed even when Taskara is closed: `KEY · who did what` plus a short excerpt;
  clicking opens the issue. Needs HTTPS (or `localhost`); on iPhone/iPad, add Taskara to the Home
  Screen first. Pushes come from this Mac's backend, so the Mac must be awake. Nothing extra to
  install: VAPID keys and subscriptions are kept in `backend/.state/`.
- **Confluence (read-only)** — recently viewed pages and search (loaded as you scroll), the
  space's page tree, and a page reader with images, tables, smart links and comments; macros
  show a placeholder. The page list can be hidden for a wider reader. Links to Jira
  issues or Confluence pages — in descriptions, comments, pages, and an issue's "Confluence
  pages" — open inside Taskara (⌘/Ctrl-click still opens a new tab).
- **Search & navigation** — the header *Search* finds issues and Confluence pages. The URL
  tracks the view, project, open issue and Confluence page (`/board?issue=ABC-12`), so browser
  Back/Forward, refresh and bookmarks work. No keyboard shortcuts (Esc still closes things).
- **Fast reopen** — lists (projects, issues, board, Home, notifications) are kept in the
  browser for a day, so opening the app shows them at once and only stale ones refetch; issue
  details and comments are always loaded fresh. *↻* in the header, pulling down on a phone, or a
  browser reload refetches everything on screen (a thin bar shows progress; the page stays usable).
  A new build drops the saved lists.

Things it deliberately leaves to Jira: workflow screens with required fields, custom
fields, watchers, history, creating projects, admin.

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
| Logs | `~/Library/Logs/taskara.log` (timestamped) |
| Jira call counts | <http://localhost:5173/api/metrics> — per endpoint, last minute/hour and since start (in memory) |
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
