import { useQuery } from "@tanstack/react-query";
import { useContext, useMemo, useState } from "react";
import { ErrorDisplay, LoadingSpinner } from "../../components/ui/Feedback";
import { Icon } from "../../components/ui/Icon";
import { IssueTypeIcon, PriorityIcon, StatusBadge } from "../../components/ui/StatusBadge";
import { API, CACHE_LIST, CACHE_STATIC } from "../../lib/api";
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

/* ── Home: My work ──
 * What is assigned to me, across every project, laid out by where it is in the workflow: in
 * progress (grouped by status, earliest step first), to do (most urgent first), and what I
 * finished this week. One Jira search; the issue opens in the panel.
 */

export const DONE_DAYS = 7;
const MAX_ISSUES = 100;
/** Issues shown per status before "+N more", so one long column doesn't bury the rest. */
export const GROUP_PREVIEW = 5;

type Category = "new" | "indeterminate" | "done";

/** Rough workflow position from a status name (Jira doesn't expose the order): lower comes first. */
export function stepRank(name: string, category: string): number {
  const n = name.toLowerCase();
  if (category === "new") return /ready/.test(n) ? 0 : /backlog/.test(n) ? 2 : 1;
  if (/release|controlled|deploy|launch/.test(n)) return 5;
  if (/\bpo\b|signoff|sign-off|approv|accept/.test(n)) return 4;
  if (/qa|test|verif/.test(n)) return 3;
  if (/review/.test(n)) return 2;
  if (/progress|develop|doing|implement/.test(n)) return 0;
  return 1;
}

interface StatusGroup {
  status: string;
  category: string;
  issues: Issue[];
}

function groupByStatus(issues: Issue[], priorityRank: (name?: string) => number): StatusGroup[] {
  const groups = new Map<string, StatusGroup>();
  for (const issue of issues) {
    const status = issue.status?.name || "—";
    const g = groups.get(status) ?? { status, category: issue.status?.category || "", issues: [] };
    g.issues.push(issue);
    groups.set(status, g);
  }
  const ordered = [...groups.values()].sort((a, b) => stepRank(a.status, a.category) - stepRank(b.status, b.category) || a.status.localeCompare(b.status));
  for (const g of ordered) {
    g.issues.sort((a, b) => priorityRank(a.priority?.name) - priorityRank(b.priority?.name) || Date.parse(b.updated) - Date.parse(a.updated));
  }
  return ordered;
}

function IssueRow({ issue, onSelect, showStatus }: { issue: Issue; onSelect: (key: string) => void; showStatus?: boolean }) {
  const updated = (
    <span className="shrink-0 text-xs text-zinc-500 sm:w-14 sm:text-right" title={new Date(issue.updated).toLocaleString()}>
      {timeAgo(Date.parse(issue.updated))}
    </span>
  );
  return (
    <button
      onClick={() => onSelect(issue.key)}
      // Phones: key, priority and age on top, the summary below (two lines). Wider: one line.
      className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left text-sm transition-colors hover:bg-zinc-800 cursor-pointer sm:flex-nowrap"
      data-testid="my-work-issue"
    >
      <IssueTypeIcon type={issue.type} />
      <span className="shrink-0 font-mono text-xs text-blue-400 sm:w-[5.5rem]">{issue.key}</span>
      <span className="order-last line-clamp-2 w-full text-zinc-200 sm:order-none sm:w-auto sm:min-w-0 sm:flex-1 sm:truncate" title={issue.summary}>
        {issue.summary}
      </span>
      {showStatus && <span className="hidden shrink-0 sm:inline"><StatusBadge status={issue.status?.name} category={issue.status?.category} /></span>}
      <span className="ml-auto flex shrink-0 items-center gap-3 sm:ml-0">
        <PriorityIcon priority={issue.priority?.name} />
        {updated}
      </span>
    </button>
  );
}

function Section({ title, count, children, testId }: { title: string; count: number; children: React.ReactNode; testId: string }) {
  return (
    <section data-testid={testId}>
      <h3 className="mb-2 flex items-baseline gap-2 text-sm font-semibold uppercase tracking-wider text-zinc-300">
        {title} <span className="text-xs font-normal normal-case tracking-normal text-zinc-500">{count}</span>
      </h3>
      {children}
    </section>
  );
}

export function DashboardPage({ onSetView, onSelectIssue }: { onSetView: (v: View) => void; onSelectIssue: (key: string) => void }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["my-work"],
    queryFn: async () => {
      const params = new URLSearchParams({ assignee: "me", done_days: String(DONE_DAYS), max_results: String(MAX_ISSUES), sort_by: "updated", sort_order: "DESC" });
      const res = await fetch(`${API}/api/issues?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ issues: Issue[]; nextPageToken?: string | null }>;
    },
    staleTime: CACHE_LIST,
  });
  // Jira lists priorities most urgent first; that order ranks the to-do list.
  const { data: priorities } = useQuery({
    queryKey: ["priorities"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/priorities`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ id: string; name: string }[]>;
    },
    staleTime: CACHE_STATIC,
  });
  const [showDone, setShowDone] = useState(false);

  const { inProgress, toDo, done } = useMemo(() => {
    const order = new Map((priorities ?? []).map((p, i) => [p.name, i]));
    const rank = (name?: string) => (name && order.has(name) ? order.get(name)! : order.size);
    const by = (c: Category) => (data?.issues ?? []).filter((i) => (i.status?.category || "new") === c);
    const doneIssues = by("done").sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
    return { inProgress: groupByStatus(by("indeterminate"), rank), toDo: groupByStatus(by("new"), rank), done: doneIssues };
  }, [data, priorities]);
  const inProgressCount = inProgress.reduce((n, g) => n + g.issues.length, 0);
  const toDoCount = toDo.reduce((n, g) => n + g.issues.length, 0);

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const groupList = (groups: StatusGroup[]) => (
    <div className="divide-y divide-zinc-800 overflow-hidden rounded-lg border border-zinc-700">
      {groups.map((g) => {
        const open = expanded.has(g.status);
        const shown = open ? g.issues : g.issues.slice(0, GROUP_PREVIEW);
        const hidden = g.issues.length - shown.length;
        return (
          <div key={g.status} data-testid="my-work-group">
            <div className="flex items-center gap-2 bg-zinc-900/60 px-4 py-1.5">
              <StatusBadge status={g.status} category={g.category} />
              <span className="text-xs text-zinc-500">{g.issues.length}</span>
            </div>
            <div className="divide-y divide-zinc-800/60">
              {shown.map((i) => <IssueRow key={i.id} issue={i} onSelect={onSelectIssue} />)}
              {hidden > 0 && (
                <button
                  onClick={() => setExpanded((prev) => new Set(prev).add(g.status))}
                  className="w-full px-4 py-2 text-left text-xs text-blue-400 transition-colors hover:bg-zinc-800 hover:text-blue-300 cursor-pointer"
                >
                  +{hidden} more
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6" data-testid="dashboard-page">
      <div className="mb-5">
        <h2 className="text-xl font-bold text-zinc-100">My work</h2>
        <p className="mt-0.5 text-sm text-zinc-500" data-testid="my-work-summary">
          {data ? `${inProgressCount} in progress · ${toDoCount} to do · ${done.length} done this week` : "Assigned to you, across projects"}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          {isLoading ? (
            <LoadingSpinner message="Loading your work…" />
          ) : error ? (
            <ErrorDisplay error={error as Error} />
          ) : inProgressCount + toDoCount + done.length === 0 ? (
            <p className="rounded-lg border border-dashed border-zinc-700 px-4 py-6 text-center text-sm text-zinc-500" data-testid="my-work-empty">
              Nothing is assigned to you right now.
            </p>
          ) : (
            <>
              {inProgressCount > 0 && <Section title="In progress" count={inProgressCount} testId="my-work-in-progress">{groupList(inProgress)}</Section>}
              {toDoCount > 0 && <Section title="To do" count={toDoCount} testId="my-work-to-do">{groupList(toDo)}</Section>}
              {done.length > 0 && (
                <Section title="Done this week" count={done.length} testId="my-work-done">
                  {showDone ? (
                    <div className="divide-y divide-zinc-800 overflow-hidden rounded-lg border border-zinc-700">
                      {done.map((i) => <IssueRow key={i.id} issue={i} onSelect={onSelectIssue} showStatus />)}
                    </div>
                  ) : (
                    <button onClick={() => setShowDone(true)} className="text-xs text-blue-400 hover:text-blue-300 cursor-pointer">
                      Show {done.length} finished
                    </button>
                  )}
                </Section>
              )}
              {data?.nextPageToken && (
                <p className="text-xs text-zinc-500">Showing the {MAX_ISSUES} most recently updated. Use the List with the Me filter for the rest.</p>
              )}
            </>
          )}
        </div>

        <aside className="min-w-0">
          <RecentConfluencePages onViewAll={() => onSetView("confluence")} />
        </aside>
      </div>
    </div>
  );
}
