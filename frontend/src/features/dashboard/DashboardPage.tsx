import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ErrorDisplay, LoadingSpinner } from "../../components/ui/Feedback";
import { Icon } from "../../components/ui/Icon";
import { IssueTypeIcon, PriorityIcon, StatusBadge } from "../../components/ui/StatusBadge";
import { API, CACHE_LIST, CACHE_STATIC } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import { LinkRouterContext } from "../../lib/links";
import type { ConfluenceSearchPage, Issue, NotificationEvent, View } from "../../types";
import { ActorAvatar, describe, fetchNotificationPage } from "../notifications/NotificationBell";
import { isRead, useReadState } from "../notifications/readState";

/* ── Home: My work ──
 * What is assigned to me, across every project: a row of counts per workflow step (click one to
 * focus the lists on it), what needs me (unread direct notifications, from the bell's own data),
 * then the work itself — in progress grouped by status (earliest step first) beside to do (most
 * urgent first) and what I finished this week — and the Confluence pages I read last.
 * One Jira search; everything else comes from data the app already has.
 */

export const DONE_DAYS = 7;
/** Work nobody has touched for this long is stale and left off Home (it's still in the List). */
export const STALE_DAYS = 90;
const MAX_ISSUES = 100;
/** Issues shown per status before "+N more", so one long status doesn't bury the rest. */
export const GROUP_PREVIEW = 5;
export const HOME_CONFLUENCE_COUNT = 5;
const NEEDS_YOU_COUNT = 6;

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

export type Step = "doing" | "review" | "po" | "release" | "todo" | "done";

export function stepOf(issue: Issue): Step {
  const category = issue.status?.category || "new";
  if (category === "new") return "todo";
  if (category === "done") return "done";
  const rank = stepRank(issue.status?.name || "", category);
  return rank <= 1 ? "doing" : rank <= 3 ? "review" : rank === 4 ? "po" : "release";
}

// A small dot tells the steps apart (no coloured borders).
const STEPS: { id: Step; label: string; short?: string; dot: string }[] = [
  { id: "doing", label: "Doing", dot: "bg-blue-500" },
  { id: "review", label: "Review", dot: "bg-purple-500" },
  { id: "po", label: "Waiting PO", dot: "bg-amber-500" },
  { id: "release", label: "Release", dot: "bg-teal-500" },
  { id: "todo", label: "To do", dot: "bg-zinc-500" },
  { id: "done", label: "Done this week", short: "Done", dot: "bg-green-500" },
];

/* ── Extra context per issue (no extra Jira calls except one bulk "status since") ── */

export type AgentRunStage = "implementing" | "pr-ready" | "qa-passed" | "qa-exception";

const AGENT_RUN: { stage: AgentRunStage; match: RegExp; label: string; tone: string }[] = [
  { stage: "qa-exception", match: /QA exception|QA failed/i, label: "QA exception", tone: "bg-amber-500" },
  { stage: "qa-passed", match: /^QA passed/i, label: "QA passed", tone: "bg-green-500" },
  { stage: "pr-ready", match: /Automated implementation complete/i, label: "PR ready", tone: "bg-blue-500" },
  { stage: "implementing", match: /Automated implementation started/i, label: "Implementing", tone: "bg-zinc-400" },
];

/** Latest Agent run step per issue, read from the bot's comments already in the notifications feed. */
export function agentRunStages(events: NotificationEvent[]): Map<string, AgentRunStage> {
  const out = new Map<string, AgentRunStage>();
  for (const e of [...events].sort((a, b) => b.epochMs - a.epochMs)) {
    const key = e.issue?.key;
    if (!key || out.has(key) || e.type !== "comment" && e.type !== "mention") continue;
    const text = (e.excerpt || "").replace(/^[^A-Za-z]+/, "");
    const hit = AGENT_RUN.find((a) => a.match.test(text));
    if (hit) out.set(key, hit.stage);
  }
  return out;
}

const DAY_MS = 86_400_000;

/** Whole days from today to a yyyy-mm-dd date (negative: overdue). */
export function daysUntil(date: string, now = new Date()): number {
  const [y, m, d] = date.split("-").map(Number);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((new Date(y, m - 1, d).getTime() - today) / DAY_MS);
}

function DueChip({ date }: { date: string }) {
  const days = daysUntil(date);
  const [text, tone] =
    days < 0 ? [`Overdue ${-days}d`, "text-red-400"]
      : days === 0 ? ["Due today", "text-amber-400"]
        : days <= 2 ? [`Due in ${days}d`, "text-amber-400"]
          : [`Due ${new Date(date + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" })}`, "text-zinc-500"];
  return <span className={`shrink-0 text-xs ${tone}`} title={`Due ${date}`} data-testid="due-chip">{text}</span>;
}

function AgentRunChip({ stage }: { stage: AgentRunStage }) {
  const a = AGENT_RUN.find((x) => x.stage === stage)!;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-zinc-700 px-1.5 py-0.5 text-[11px] text-zinc-300" title={`Agent run: ${a.label}`} data-testid="agent-run-chip">
      <span className={`h-1.5 w-1.5 rounded-full ${a.tone}`} aria-hidden="true" />
      {a.label}
    </span>
  );
}

/** Days in the current status; shown from 3 days on, highlighted from a week. */
function SinceChip({ since }: { since: string }) {
  const days = Math.floor((Date.now() - Date.parse(since)) / DAY_MS);
  if (days < 3) return null;
  return (
    <span className={`shrink-0 text-xs ${days >= 7 ? "text-amber-400" : "text-zinc-500"}`} title={`In this status since ${new Date(since).toLocaleDateString()}`} data-testid="since-chip">
      {days}d in status
    </span>
  );
}

type Person = { accountId: string; displayName: string; avatarUrl: string };

interface RowExtras {
  agentRun?: AgentRunStage;
  since?: string;
  people?: Person[];
}

const STACK_MAX = 4;

function PersonAvatar({ p }: { p: Person }) {
  const [broken, setBroken] = useState(false);
  const ring = "h-6 w-6 shrink-0 rounded-full ring-2 ring-zinc-950";
  return p.avatarUrl && !broken ? (
    <img src={p.avatarUrl} alt="" title={p.displayName} onError={() => setBroken(true)} className={`${ring} bg-zinc-800`} />
  ) : (
    <span title={p.displayName} className={`${ring} flex items-center justify-center bg-zinc-700 text-[10px] font-medium text-zinc-200`}>
      {(p.displayName || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
    </span>
  );
}

/** Who has worked on the issue (commented, moved or reassigned it, reported it), newest first. */
function PeopleStack({ people }: { people: Person[] }) {
  if (!people.length) return null;
  const shown = people.slice(0, STACK_MAX);
  const more = people.length - shown.length;
  return (
    <span className="hidden shrink-0 items-center -space-x-1.5 sm:flex" aria-label={`Worked on by ${people.map((p) => p.displayName).join(", ")}`} data-testid="people-stack">
      {shown.map((p) => <PersonAvatar key={p.accountId} p={p} />)}
      {more > 0 && (
        <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-zinc-800 px-1 text-[10px] text-zinc-300 ring-2 ring-zinc-950">+{more}</span>
      )}
    </span>
  );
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

/* ── Pieces ── */

function IssueRow({ issue, onSelect, showStatus, extras }: { issue: Issue; onSelect: (key: string) => void; showStatus?: boolean; extras?: RowExtras }) {
  const done = issue.status?.category === "done";
  return (
    <button
      onClick={() => onSelect(issue.key)}
      // Phones: key, chips, priority and age on top, the summary below (two lines). Wider: one line.
      className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left text-sm transition-colors hover:bg-zinc-800 cursor-pointer sm:flex-nowrap"
      data-testid="my-work-issue"
    >
      <IssueTypeIcon type={issue.type} />
      <span className="shrink-0 font-mono text-xs text-blue-400 sm:w-[5.5rem]">{issue.key}</span>
      <span className="order-last line-clamp-2 w-full text-zinc-200 sm:order-none sm:w-auto sm:min-w-0 sm:flex-1 sm:truncate" title={issue.summary}>
        {issue.summary}
      </span>
      {extras?.agentRun && !done && <AgentRunChip stage={extras.agentRun} />}
      {issue.dueDate && !done && <DueChip date={issue.dueDate} />}
      {extras?.since && !done && <SinceChip since={extras.since} />}
      {showStatus && <span className="hidden shrink-0 sm:inline"><StatusBadge status={issue.status?.name} category={issue.status?.category} /></span>}
      {extras?.people && <PeopleStack people={extras.people} />}
      <span className="ml-auto flex shrink-0 items-center gap-3 sm:ml-0">
        <PriorityIcon priority={issue.priority?.name} />
        <span className="text-xs text-zinc-500 sm:w-14 sm:text-right" title={`Updated ${new Date(issue.updated).toLocaleString()}`}>{timeAgo(Date.parse(issue.updated))}</span>
      </span>
    </button>
  );
}

function Section({ title, count, action, children, testId }: { title: string; count?: number; action?: ReactNode; children: ReactNode; testId: string }) {
  return (
    <section className="min-w-0" data-testid={testId}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="flex items-baseline gap-2 text-sm font-semibold uppercase tracking-wider text-zinc-300">
          {title} {count !== undefined && <span className="text-xs font-normal normal-case tracking-normal text-zinc-500">{count}</span>}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function StepCards({ counts, active, onPick }: { counts: Record<Step, number>; active: Step | null; onPick: (s: Step | null) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-6" role="group" aria-label="Work by step">
      {STEPS.map((s) => {
        const on = active === s.id;
        return (
          <button
            key={s.id}
            onClick={() => onPick(on ? null : s.id)}
            aria-pressed={on}
            className={`rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer sm:px-4 sm:py-3 ${
              on ? "border-blue-500 bg-blue-600/10" : "border-zinc-700 bg-zinc-900/60 hover:border-zinc-600 hover:bg-zinc-800/60"
            }`}
            data-testid={`step-${s.id}`}
          >
            <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              <span className={`h-2 w-2 shrink-0 rounded-full ${s.dot}`} aria-hidden="true" />
              <span className="truncate">
                {s.short ? <><span className="sm:hidden">{s.short}</span><span className="hidden sm:inline">{s.label}</span></> : s.label}
              </span>
            </span>
            <span className="mt-0.5 block text-2xl font-semibold tabular-nums text-zinc-100">{counts[s.id]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Unread direct notifications (mentions, replies, assignments…), straight from the bell's feed. */
function NeedsYou({ events, onSelectIssue, onOpenPage }: { events: NotificationEvent[]; onSelectIssue: (key: string) => void; onOpenPage: (id: string) => void }) {
  const { read, markRead } = useReadState();
  const now = Date.now();
  const unread = events.filter((e) => e.direct && !isRead(e, read));
  const shown = unread.slice(0, NEEDS_YOU_COUNT);

  const open = (e: NotificationEvent) => {
    markRead(e.id);
    if (e.page) onOpenPage(e.page.id);
    else if (e.issue) onSelectIssue(e.issue.key);
  };

  return (
    <Section title="Needs you" count={unread.length} testId="needs-you">
      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-800 px-4 py-3 text-sm text-zinc-500">You're all caught up.</p>
      ) : (
        <div className="divide-y divide-zinc-800 overflow-hidden rounded-lg border border-zinc-700">
          {shown.map((e) => (
            <button
              key={e.id}
              onClick={() => open(e)}
              className="flex w-full min-w-0 items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-zinc-800 cursor-pointer"
              data-testid="needs-you-item"
            >
              <ActorAvatar name={e.actor?.displayName} url={e.actor?.avatarUrl} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-zinc-300">
                  <span className="font-medium text-zinc-100">{e.actor?.displayName || "Someone"}</span> {describe(e)}
                </span>
                <span className="block truncate text-xs text-zinc-500">
                  {e.page ? <>Confluence · {e.page.title}</> : e.issue ? <><span className="font-mono text-blue-400">{e.issue.key}</span> · {e.issue.summary}</> : null}
                </span>
              </span>
              <span className="shrink-0 text-[11px] text-zinc-500">{timeAgo(e.epochMs, now)}</span>
            </button>
          ))}
        </div>
      )}
    </Section>
  );
}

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
      <Section
        title="Recent Confluence pages"
        testId="home-confluence-section"
        action={<button onClick={onViewAll} className="text-xs text-blue-400 hover:text-blue-300 cursor-pointer">View all</button>}
      >
        {isLoading ? (
          <p className="text-sm text-zinc-500">Loading…</p>
        ) : isError ? (
          <p className="text-sm text-zinc-500">Couldn't load Confluence pages.</p>
        ) : pages.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-800 px-4 py-3 text-sm text-zinc-500">No recently viewed pages.</p>
        ) : (
          <div className="divide-y divide-zinc-800 overflow-hidden rounded-lg border border-zinc-700">
            {pages.map((p) => (
              <button
                key={p.id}
                onClick={() => open?.({ kind: "page", id: p.id })}
                className="flex w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-zinc-800 cursor-pointer"
                data-testid="home-confluence-page"
              >
                <Icon name="file-text" className="h-4 w-4 shrink-0 text-blue-400" />
                <span className="min-w-0 flex-1 truncate text-zinc-200" title={p.title}>{p.title}</span>
                <span className="hidden shrink-0 truncate text-xs text-zinc-500 sm:inline sm:max-w-48">{p.space.name || p.space.key}</span>
                {p.lastModified && <span className="w-14 shrink-0 text-right text-xs text-zinc-500">{timeAgo(Date.parse(p.lastModified))}</span>}
              </button>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

/* ── Page ── */

export function DashboardPage({ onSetView, onSelectIssue, onOpenPage }: {
  onSetView: (v: View) => void;
  onSelectIssue: (key: string) => void;
  onOpenPage: (pageId: string) => void;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["my-work"],
    queryFn: async () => {
      const params = new URLSearchParams({
        assignee: "me", done_days: String(DONE_DAYS), updated_days: String(STALE_DAYS),
        max_results: String(MAX_ISSUES), sort_by: "updated", sort_order: "DESC",
      });
      const res = await fetch(`${API}/api/issues?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ issues: Issue[]; nextPageToken?: string | null }>;
    },
    staleTime: CACHE_LIST,
  });
  // Jira lists priorities most urgent first; that order ranks each status's issues.
  const { data: priorities } = useQuery({
    queryKey: ["priorities"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/priorities`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ id: string; name: string }[]>;
    },
    staleTime: CACHE_STATIC,
  });
  // The bell (always in the header) loads and refreshes this feed; Home only reads it.
  const { data: feed } = useInfiniteQuery({
    queryKey: ["notifications"],
    queryFn: fetchNotificationPage,
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor || undefined,
    enabled: false,
  });
  const events = useMemo(() => (feed?.pages ?? []).flatMap((p) => p.events), [feed]);
  const agentRun = useMemo(() => agentRunStages(events), [events]);
  // When each issue entered its status and who worked on it: fetched after the list shows (it
  // never blocks it), one backend call for all of them.
  const ids = useMemo(() => (data?.issues ?? []).map((i) => i.id).sort(), [data]);
  const { data: activity } = useQuery({
    queryKey: ["issue-activity", ids.join(",")],
    queryFn: async () => {
      const params = new URLSearchParams();
      ids.forEach((id) => params.append("ids", id));
      const res = await fetch(`${API}/api/issues/activity?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<Record<string, { since?: string; people: Person[] }>>;
    },
    enabled: ids.length > 0,
    staleTime: CACHE_LIST,
  });
  const extras = (i: Issue): RowExtras => ({ agentRun: agentRun.get(i.key), since: activity?.[i.id]?.since, people: activity?.[i.id]?.people });
  const [focus, setFocus] = useState<Step | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const { counts, inProgress, toDo, done } = useMemo(() => {
    const order = new Map((priorities ?? []).map((p, i) => [p.name, i]));
    const rank = (name?: string) => (name && order.has(name) ? order.get(name)! : order.size);
    const issues = data?.issues ?? [];
    const c = { doing: 0, review: 0, po: 0, release: 0, todo: 0, done: 0 } as Record<Step, number>;
    for (const i of issues) c[stepOf(i)]++;
    const visible = focus ? issues.filter((i) => stepOf(i) === focus) : issues;
    const cat = (k: string) => visible.filter((i) => (i.status?.category || "new") === k);
    return {
      counts: c,
      inProgress: groupByStatus(cat("indeterminate"), rank),
      toDo: groupByStatus(cat("new"), rank),
      done: cat("done").sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated)),
    };
  }, [data, priorities, focus]);
  const inProgressCount = inProgress.reduce((n, g) => n + g.issues.length, 0);
  const toDoCount = toDo.reduce((n, g) => n + g.issues.length, 0);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const doneOpen = showDone || focus === "done";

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
              {shown.map((i) => <IssueRow key={i.id} issue={i} onSelect={onSelectIssue} extras={extras(i)} />)}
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
    <div className="mx-auto w-full max-w-[1800px] space-y-6 px-4 py-6 sm:px-6 lg:px-8" data-testid="dashboard-page">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-xl font-bold text-zinc-100">My work</h2>
        <p className="text-sm text-zinc-500" data-testid="my-work-summary">
          {data
            ? `${counts.doing + counts.review + counts.po + counts.release} in progress · ${counts.todo} to do · ${counts.done} done this week`
            : new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
        </p>
      </div>

      {data && <StepCards counts={counts} active={focus} onPick={setFocus} />}

      <NeedsYou events={events} onSelectIssue={onSelectIssue} onOpenPage={onOpenPage} />

      {isLoading ? (
        <LoadingSpinner message="Loading your work…" />
      ) : error ? (
        <ErrorDisplay error={error as Error} />
      ) : total === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-700 px-4 py-6 text-center text-sm text-zinc-500" data-testid="my-work-empty">
          Nothing is assigned to you right now.
        </p>
      ) : (
        // Wide screens: in progress beside to do / done; narrower: stacked.
        <div className="grid items-start gap-6 lg:grid-cols-2">
          {inProgressCount > 0 && (
            <Section title="In progress" count={inProgressCount} testId="my-work-in-progress">{groupList(inProgress)}</Section>
          )}
          {(toDoCount > 0 || done.length > 0) && (
            <div className="min-w-0 space-y-6">
              {toDoCount > 0 && <Section title="To do" count={toDoCount} testId="my-work-to-do">{groupList(toDo)}</Section>}
              {done.length > 0 && (
                <Section title="Done this week" count={done.length} testId="my-work-done">
                  {doneOpen ? (
                    <div className="divide-y divide-zinc-800 overflow-hidden rounded-lg border border-zinc-700">
                      {done.map((i) => <IssueRow key={i.id} issue={i} onSelect={onSelectIssue} showStatus extras={extras(i)} />)}
                    </div>
                  ) : (
                    <button onClick={() => setShowDone(true)} className="text-xs text-blue-400 hover:text-blue-300 cursor-pointer">
                      Show {done.length} finished
                    </button>
                  )}
                </Section>
              )}
            </div>
          )}
          <p className="text-xs text-zinc-500 lg:col-span-2">
            {data?.nextPageToken ? `Showing the ${MAX_ISSUES} most recently updated. ` : ""}
            Work untouched for {STALE_DAYS} days is left out; the List with the Me filter shows everything.
          </p>
        </div>
      )}

      <RecentConfluencePages onViewAll={() => onSetView("confluence")} />
    </div>
  );
}
