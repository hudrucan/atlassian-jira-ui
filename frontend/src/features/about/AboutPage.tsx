import { Icon } from "../../components/ui/Icon";
import type { IconName } from "../../components/ui/Icon";
import { Logo } from "../../components/ui/Logo";
import { APP_VERSION } from "../../lib/api";
import { useJiraHost } from "../../lib/jira";

/* ── About ── */

export const FEATURE_GROUPS: { icon: IconName; title: string; description: string }[] = [
  { icon: "board", title: "Board", description: "Your team's real Jira board columns, swimlanes, and drag-and-drop that uses the right transition." },
  { icon: "list", title: "List", description: "Sortable single-line table with type, status and assignee filters (incl. Me / Unassigned) and saved filters." },
  { icon: "file-text", title: "Issue panel", description: "Lossless rich-text editing, comments with threaded replies and @mentions, attachments, parent/children and links." },
  { icon: "home", title: "Home", description: "Your recent issues, active sprints of the selected project and recent projects with search." },
  { icon: "sprint", title: "Sprints", description: "Sprint dashboard with burndown, velocity and scope changes; create, start and complete sprints." },
  { icon: "file-text", title: "Confluence", description: "Read-only: recently viewed pages, search and a page reader; Jira ↔ Confluence links open in-app." },
  { icon: "bell", title: "Notifications & navigation", description: "A bell for mentions, replies and changes on your issues; ⌘K palette, shortcuts (press ?) and URLs that work with Back/Forward." },
];

const STACK = ["React 19", "TanStack Query", "TipTap", "Tailwind CSS", "FastAPI", "Vite"];

export function AboutPage() {
  const jiraHost = useJiraHost();

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6" data-testid="about-page">
      {/* App */}
      <div className="flex flex-wrap items-center gap-4 rounded-lg border border-zinc-700 bg-zinc-800/50 p-6">
        <Logo className="h-12 w-12" />
        <div className="mr-auto">
          <h2 className="flex items-baseline gap-2 text-xl font-bold text-zinc-100">
            Taskara
            <span className="text-sm font-normal text-zinc-500" data-testid="about-version">v{APP_VERSION}</span>
          </h2>
          <p className="text-sm text-zinc-400">A lightweight UI for Jira Cloud — personal fork, runs locally.</p>
        </div>
        <div className="flex gap-4 text-sm">
          <a
            href="https://github.com/hudrucan/atlassian-jira-ui"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-blue-400 transition-colors hover:text-blue-300"
            data-testid="about-github-link"
          >
            GitHub
          </a>
          <a
            href="https://github.com/ALT-F1-OpenClaw/atlassian-jira-ui"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-blue-400 transition-colors hover:text-blue-300"
            data-testid="about-upstream-link"
            title="Forked from Taskara by ALT-F1 SRL (MIT)"
          >
            Upstream
          </a>
        </div>
      </div>

      {/* Features */}
      <div>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-zinc-300">What's in it</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {FEATURE_GROUPS.map((f) => (
            <div key={f.title} className="flex gap-3 rounded-lg border border-zinc-700 bg-zinc-800/50 p-4" data-testid="feature-card">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-zinc-700/60 text-zinc-300">
                <Icon name={f.icon} />
              </span>
              <div>
                <h4 className="text-sm font-medium text-zinc-200">{f.title}</h4>
                <p className="text-xs leading-relaxed text-zinc-400">{f.description}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-zinc-500">
          Left to Jira: workflow screens with required fields, custom fields, watchers, history and admin.
        </p>
      </div>

      {/* Local setup */}
      <div className="rounded-lg border border-zinc-700 bg-zinc-800/50 p-5 text-sm" data-testid="about-local">
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-zinc-300">This install</h3>
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
          <dt className="text-zinc-500">Jira site</dt>
          <dd className="truncate text-zinc-200">{jiraHost || "Not configured"}</dd>
          <dt className="text-zinc-500">Auth</dt>
          <dd className="text-zinc-200">API token from <code>backend/.env</code> (edit in Settings)</dd>
          <dt className="text-zinc-500">Logs</dt>
          <dd><code className="text-zinc-200">~/Library/Logs/taskara.log</code></dd>
          <dt className="text-zinc-500">Restart</dt>
          <dd className="overflow-x-auto"><code className="whitespace-nowrap text-zinc-200">launchctl kickstart -k gui/$(id -u)/local.taskara</code></dd>
        </dl>
      </div>

      <p className="text-center text-xs text-zinc-600" data-testid="about-stack">{STACK.join(" · ")}</p>
    </div>
  );
}
