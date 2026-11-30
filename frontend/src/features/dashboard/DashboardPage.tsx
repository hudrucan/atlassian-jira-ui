import { useQuery } from "@tanstack/react-query";
import { useContext } from "react";
import { LoadingSpinner } from "../../components/ui/Feedback";
import { Icon } from "../../components/ui/Icon";
import { OpenInJira } from "../../components/ui/OpenInJira";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { ProjectAvatar, ProjectSearchInput, useProjectPicker } from "../projects/ProjectPicker";
import { API, CACHE_LIST } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import { LinkRouterContext } from "../../lib/links";
import type { ConfluenceSearchPage, Issue, View } from "../../types";

export const HOME_CONFLUENCE_COUNT = 5;

/** The last few Confluence pages viewed; opens them in Taskara's reader. */
function RecentConfluencePages({ onViewAll }: { onViewAll: () => void }) {
  const open = useContext(LinkRouterContext);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["home-confluence"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/confluence/recent?limit=${HOME_CONFLUENCE_COUNT}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ConfluenceSearchPage>;
    },
    staleTime: CACHE_LIST,
  });
  const pages = (data?.results ?? []).slice(0, HOME_CONFLUENCE_COUNT);

  return (
    <div data-testid="home-confluence">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">Recent Confluence pages</h3>
        <button onClick={onViewAll} className="text-xs text-blue-400 hover:text-blue-300 cursor-pointer">View all</button>
      </div>
      {isLoading ? (
        <p className="text-sm text-zinc-500">Loading…</p>
      ) : isError ? (
        <p className="text-sm text-zinc-500">Couldn't load Confluence pages.</p>
      ) : pages.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-800 px-4 py-3 text-sm text-zinc-500">No recently viewed pages.</p>
      ) : (
        <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-700">
          {pages.map((p) => (
            <button
              key={p.id}
              onClick={() => open?.({ kind: "page", id: p.id })}
              className="flex w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-zinc-800 cursor-pointer"
              data-testid="home-confluence-page"
            >
              <Icon name="file-text" className="h-4 w-4 shrink-0 text-blue-400" />
              <span className="flex-1 truncate text-zinc-200" title={p.title}>{p.title}</span>
              <span className="hidden shrink-0 truncate text-xs text-zinc-500 sm:inline sm:max-w-40">{p.space.name || p.space.key}</span>
              {p.lastModified && <span className="shrink-0 text-xs text-zinc-500">{timeAgo(Date.parse(p.lastModified))}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Dashboard Landing Page (13.4) ── */

/** Sprints left "active" in Jira long after their end date are noise, not work in progress. */
export const STALE_SPRINT_DAYS = 14;

export function DashboardPage({
  projects,
  project,
  onSelectProject,
  onSetView,
  onCreateIssue,
  onOpenSearch,
  onSelectIssue,
}: {
  projects: { key: string; name: string; id: string; avatarUrl?: string }[] | undefined;
  /** Selected project: active sprints are limited to its boards. */
  project: string;
  onSelectProject: (key: string) => void;
  onSetView: (v: View) => void;
  onCreateIssue: () => void;
  onOpenSearch: () => void;
  onSelectIssue?: (key: string) => void;
}) {
  const picker = useProjectPicker(projects, 6);
  const projectName = projects?.find((p) => p.key === project)?.name;
  const { data: sprintsData, isLoading: sprintsQueryLoading } = useQuery({
    queryKey: ["dashboard-sprints", project],
    queryFn: async () => {
      const res = await fetch(`${API}/api/sprints?state=active&project=${encodeURIComponent(project)}`);
      if (!res.ok) return { sprints: [] };
      return res.json() as Promise<{ sprints: { id: number; name: string; state: string; startDate: string; endDate: string; goal: string; boardId: number; boardName: string }[] }>;
    },
    enabled: !!project,
    staleTime: CACHE_LIST,
  });
  const sprintsLoading = !!project && sprintsQueryLoading;

  const { data: recentIssues, isLoading: issuesLoading } = useQuery({
    queryKey: ["dashboard-recent-issues", "involving-me"],
    queryFn: async () => {
      // Only issues I'm assigned to, reported or watch — not whatever changed last across the site.
      const res = await fetch(`${API}/api/issues?sort_by=updated&sort_order=DESC&max_results=5&involving=me`);
      if (!res.ok) return { issues: [], total: 0 };
      return res.json() as Promise<{ issues: Issue[]; total: number }>;
    },
  });

  const staleBefore = Date.now() - STALE_SPRINT_DAYS * 86_400_000;
  const activeSprints = (sprintsData?.sprints ?? []).filter(
    (s) => s.state === "active" && !(s.endDate && new Date(s.endDate).getTime() < staleBefore),
  );

  if (sprintsLoading && issuesLoading) {
    return <LoadingSpinner message="Loading dashboard…" />;
  }

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-6" data-testid="dashboard-page">
      <div>
        <h2 className="text-xl font-bold text-zinc-100">Welcome to Taskara</h2>
        <p className="mt-1 text-sm text-zinc-400">Quick overview of your work</p>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {([
          { id: "create", label: "Create issue", icon: "plus", onClick: onCreateIssue },
          { id: "search", label: "Search", icon: "search", onClick: onOpenSearch },
          { id: "board", label: "Board", icon: "board", onClick: () => onSetView("board") },
          { id: "confluence", label: "Confluence", icon: "file-text", onClick: () => onSetView("confluence") },
        ] as const).map((a) => (
          <button
            key={a.id}
            onClick={a.onClick}
            className="group flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-3 text-sm text-zinc-300 transition-colors hover:border-blue-600/60 hover:bg-blue-600/10 hover:text-zinc-100 cursor-pointer"
            data-testid={`quick-action-${a.id}`}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-zinc-800 text-zinc-400 transition-colors group-hover:bg-blue-600/20 group-hover:text-blue-300">
              <Icon name={a.icon} />
            </span>
            <span className="truncate">{a.label}</span>
          </button>
        ))}
      </div>

      {/* Active Sprints — only the selected project's boards */}
      <div>
        <h3 className="mb-3 text-sm font-semibold text-zinc-300 uppercase tracking-wider">
          Active sprints{projectName ? <span className="ml-1.5 normal-case tracking-normal text-zinc-500">· {projectName}</span> : null}
        </h3>
        {!project ? (
          <p className="rounded-lg border border-dashed border-zinc-800 px-4 py-3 text-sm text-zinc-500" data-testid="empty-sprints-dashboard">
            Pick a project to see its active sprints.
          </p>
        ) : sprintsLoading ? (
          <LoadingSpinner message="Loading sprints…" />
        ) : activeSprints.length === 0 ? (
          <p className="flex items-center gap-2 rounded-lg border border-dashed border-zinc-800 px-4 py-3 text-sm text-zinc-500" data-testid="empty-sprints-dashboard">
            <Icon name="sprint" className="h-4 w-4 shrink-0" />
            No active sprints in {projectName ?? project}.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {activeSprints.map((sprint) => {
              const start = sprint.startDate ? new Date(sprint.startDate) : null;
              const end = sprint.endDate ? new Date(sprint.endDate) : null;
              const now = new Date();
              const totalDays = start && end ? Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000)) : 1;
              const elapsed = start ? Math.max(0, Math.ceil((now.getTime() - start.getTime()) / 86400000)) : 0;
              const pct = Math.min(100, Math.round((elapsed / totalDays) * 100));
              return (
                <button
                  key={sprint.id}
                  onClick={() => onSetView("board")}
                  className="rounded-lg border border-zinc-700 bg-zinc-800/50 p-4 text-left hover:border-zinc-600 hover:bg-zinc-800 transition-colors cursor-pointer w-full"
                >
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="font-medium text-zinc-200">
                      {sprint.name}
                      {sprint.boardId && (() => {
                        const pk = (sprint as unknown as Record<string, string>).projectKey || "";
                        const typeKey = (sprint as unknown as Record<string, string>).projectTypeKey || "";
                        if (!pk) return null;
                        let boardPath: string;
                        if (typeKey === "business") boardPath = `/jira/core/projects/${pk}/board`;
                        else if (typeKey === "software-classic") boardPath = `/jira/software/c/projects/${pk}/boards/${sprint.boardId}`;
                        else boardPath = `/jira/software/projects/${pk}/boards/${sprint.boardId}`;
                        return <OpenInJira path={boardPath} className="text-xs ml-2" />;
                      })()}
                    </h4>
                    {end && end.getTime() < now.getTime() ? (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-300" title="Past its end date but not closed in Jira">Overdue</span>
                    ) : (
                      <span className="rounded-full bg-green-500/15 px-2 py-0.5 text-xs text-green-300">Active</span>
                    )}
                  </div>
                  {sprint.goal && <p className="text-xs text-zinc-400 mb-2">{sprint.goal}</p>}
                  <div className="mt-2">
                    <div className="flex justify-between text-xs text-zinc-500 mb-1">
                      <span>{start?.toLocaleDateString()}</span>
                      <span>{pct}% elapsed</span>
                      <span>{end?.toLocaleDateString()}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-zinc-700">
                      <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent Issues */}
      <div>
        <h3 className="mb-3 text-sm font-semibold text-zinc-300 uppercase tracking-wider" title="Assigned to you, reported by you, or watched">My recent issues</h3>
        {issuesLoading ? (
          <LoadingSpinner message="Loading issues…" />
        ) : (!recentIssues || recentIssues.issues.length === 0) ? (
          <div className="rounded-lg border border-dashed border-zinc-700 p-6 text-center" data-testid="empty-issues-dashboard">
            <Icon name="inbox" className="mx-auto mb-2 h-7 w-7 text-zinc-600" />
            <p className="text-sm text-zinc-400">No issues found</p>
            <button
              onClick={onCreateIssue}
              className="mt-3 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
            >
              Create your first issue
            </button>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-700">
            {recentIssues.issues.map((issue) => (
              <button
                key={issue.id}
                onClick={() => { onSelectIssue?.(issue.key); }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-zinc-800 transition-colors cursor-pointer text-left"
              >
                <span className="font-mono text-xs text-blue-400 shrink-0">{issue.key}</span>
                <OpenInJira path={`/browse/${issue.key}`} className="text-xs" />
                <span className="text-xs text-zinc-500 shrink-0">{projects?.find((p) => issue.key.startsWith(p.key + "-"))?.name || ""}</span>
                <span className="flex-1 truncate text-zinc-200">{issue.summary}</span>
                <StatusBadge status={issue.status?.name} category={issue.status?.category} />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Recent Confluence pages */}
      <RecentConfluencePages onViewAll={() => onSetView("confluence")} />

      {/* Projects: recents + search, not every project in the site */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
            {picker.searching ? "Projects" : "Recent projects"}
          </h3>
          <div className="w-full sm:w-64">
            <ProjectSearchInput value={picker.query} onChange={picker.setQuery} />
          </div>
        </div>
        {picker.items.length > 0 && (
          <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-700" data-testid="dashboard-projects">
            {picker.items.map((p) => (
              <button
                key={p.key}
                onClick={() => { onSelectProject(p.key); onSetView("list"); }}
                aria-current={p.key === project ? "true" : undefined}
                className={`flex w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-zinc-800 cursor-pointer ${p.key === project ? "bg-blue-600/10" : ""}`}
              >
                <ProjectAvatar p={p} size="sm" />
                <span className="flex-1 truncate text-zinc-200" title={p.name}>{p.name}</span>
                <span className="shrink-0 font-mono text-xs text-zinc-500">{p.key}</span>
              </button>
            ))}
          </div>
        )}
        {!picker.pending && picker.items.length === 0 && (
          <p className="text-sm text-zinc-500">{picker.searching ? "No projects match." : "No recent projects yet — search to find one."}</p>
        )}
        {picker.pending && <p className="text-sm text-zinc-600">{picker.query.trim() ? "Searching…" : "Loading…"}</p>}
      </div>
    </div>
  );
}
