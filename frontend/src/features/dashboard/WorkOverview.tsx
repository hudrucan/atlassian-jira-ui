import type { Issue } from "../../types";
import { daysSince, daysUntil } from "../issue/IssueContext";
import type { Step } from "./DashboardPage";

/* ── My work overview ──
 * Where the work sits and what needs a look, from data Home already has (the my-work search and
 * the activity batch): a flow bar of the in-progress steps, then cards for work stuck with you,
 * work waiting on others, due dates, and what got done this week against last week.
 */

/** The in-progress steps in workflow order, as one ordinal blue ramp (validated light and dark). */
export const FLOW: { id: Step; label: string; color: string }[] = [
  { id: "doing", label: "Doing", color: "#84b9f3" },
  { id: "review", label: "Review", color: "#519ced" },
  { id: "signoff", label: "Sign-off", color: "#257de0" },
  { id: "release", label: "Release", color: "#1b64be" },
];

/** In your own court (Doing) this long without moving: stuck. */
export const STUCK_DAYS = 7;
/** In someone else's (Review, Sign-off, the release rollout) this long: worth a nudge. */
export const WAITING_DAYS = 3;
/** Due dates this close (or past) show up. */
export const DUE_WITHIN_DAYS = 7;
const CARD_ROWS = 3;
const DAY_MS = 86_400_000;

export interface OverviewProps {
  issues: Issue[];
  stepOf: (i: Issue) => Step;
  /** Issue id → ISO time it entered its status (from the activity batch; undefined while loading). */
  since?: Record<string, string | undefined>;
  activityLoaded: boolean;
  /** Done in the 7 days before this week. */
  doneLastWeek: number;
  active: Step | null;
  onPick: (s: Step | null) => void;
  onSelectIssue: (key: string) => void;
}

const doneAt = (i: Issue) => Date.parse(i.statusChangedAt || i.updated);

export function WorkOverview({ issues, stepOf, since, activityLoaded, doneLastWeek, active, onPick, onSelectIssue }: OverviewProps) {
  const days = (i: Issue) => (since?.[i.id] ? daysSince(since[i.id]!) : undefined);
  const byStep = (s: Step) => issues.filter((i) => stepOf(i) === s);
  const oldestFirst = (list: Issue[]) => list.filter((i) => days(i) !== undefined).sort((a, b) => days(b)! - days(a)!);

  const flow = FLOW.map((f) => {
    const list = byStep(f.id);
    const oldest = oldestFirst(list)[0];
    return { ...f, count: list.length, oldest: oldest ? days(oldest) : undefined };
  });
  const stuck = oldestFirst(byStep("doing")).filter((i) => days(i)! >= STUCK_DAYS);
  const waiting = oldestFirst([...byStep("review"), ...byStep("signoff"), ...byStep("release")]).filter((i) => days(i)! >= WAITING_DAYS);
  const due = issues
    .filter((i) => i.dueDate && (i.status?.category || "new") !== "done" && daysUntil(i.dueDate) <= DUE_WITHIN_DAYS)
    .sort((a, b) => daysUntil(a.dueDate!) - daysUntil(b.dueDate!));
  const done = byStep("done");
  const todo = byStep("todo").length;

  const stepName = (i: Issue) => FLOW.find((f) => f.id === stepOf(i))?.label ?? i.status?.name;
  const dueText = (i: Issue) => {
    const d = daysUntil(i.dueDate!);
    return d < 0 ? `overdue ${-d}d` : d === 0 ? "due today" : `due in ${d}d`;
  };

  return (
    <div className="space-y-3" data-testid="work-overview">
      <FlowBar flow={flow} todo={todo} done={done.length} active={active} onPick={onPick} />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 xl:grid-cols-4">
        <AttentionCard
          title="Stuck with you"
          hint={`In Doing with no move for ${STUCK_DAYS}+ days`}
          testId="card-stuck"
          items={stuck}
          loading={!activityLoaded}
          detail={(i) => `${stepName(i)} ${days(i)}d`}
          onSelectIssue={onSelectIssue}
        />
        <AttentionCard
          title="Waiting on others"
          hint={`Review, Sign-off or Release for ${WAITING_DAYS}+ days`}
          testId="card-waiting"
          items={waiting}
          loading={!activityLoaded}
          detail={(i) => `${stepName(i)} ${days(i)}d`}
          onSelectIssue={onSelectIssue}
        />
        <AttentionCard
          title="Due soon"
          hint={`Overdue or due within ${DUE_WITHIN_DAYS} days`}
          testId="card-due"
          items={due}
          detail={dueText}
          warn={(i) => daysUntil(i.dueDate!) < 0}
          onSelectIssue={onSelectIssue}
        />
        <DoneCard done={done} lastWeek={doneLastWeek} />
      </div>
    </div>
  );
}

/* ── Flow bar: one whole (work in progress) split by step; each part filters the lists ── */

function FlowBar({ flow, todo, done, active, onPick }: {
  flow: (typeof FLOW[number] & { count: number; oldest?: number })[];
  todo: number;
  done: number;
  active: Step | null;
  onPick: (s: Step | null) => void;
}) {
  const total = flow.reduce((n, f) => n + f.count, 0);
  const pick = (s: Step) => onPick(active === s ? null : s);
  // Quiet by default: the bar stays dim and only the picked step lights up (the legend carries the numbers).
  const lit = (s: Step) => (active === s ? "opacity-100" : "opacity-30 hover:opacity-60");
  const summary = flow.map((f) => `${f.label} ${f.count}`).join(", ");

  return (
    <section className="rounded-lg border border-zinc-700 bg-zinc-900/60 p-3 sm:p-4" aria-label="Work by step" data-testid="flow">
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">In progress</h3>
        <span className="text-xs text-zinc-500 tabular-nums">{total}</span>
      </div>
      {total > 0 ? (
        <div className="flex h-1.5 gap-0.5" role="group" aria-label={`In progress by step: ${summary}`}>
          {flow.filter((f) => f.count > 0).map((f) => {
            const share = f.count / total;
            return (
              <button
                key={f.id}
                onClick={() => pick(f.id)}
                aria-pressed={active === f.id}
                aria-label={`${f.label}: ${f.count} (${Math.round(share * 100)}%)${f.oldest !== undefined ? `, oldest ${f.oldest} days` : ""}`}
                title={`${f.label}: ${f.count} (${Math.round(share * 100)}%)${f.oldest !== undefined ? ` · oldest ${f.oldest}d` : ""}`}
                // 6px to see, a taller strip to tap (the ::before reaches above and below).
                className={`relative min-w-0 rounded-full transition-opacity cursor-pointer before:absolute before:-inset-y-2 before:inset-x-0 ${lit(f.id)}`}
                style={{ flex: `${f.count} 1 0`, background: f.color }}
                data-testid={`flow-${f.id}`}
              >
              </button>
            );
          })}
        </div>
      ) : (
        <p className="py-1 text-sm text-zinc-500">Nothing in progress.</p>
      )}
      {/* Legend in bar order (names the parts, adds the oldest), then the two ends of the flow. */}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-1 gap-y-1">
        {flow.map((f) => (
          <LegendChip key={f.id} id={f.id} active={active} onPick={pick} dot={<span className="h-2 w-2 shrink-0 rounded-full" style={{ background: f.color }} />}>
            <span>{f.label}</span><span className="font-semibold text-zinc-200 tabular-nums">{f.count}</span>
            {f.oldest !== undefined && f.count > 0 && <span className={`tabular-nums ${f.oldest >= STUCK_DAYS ? "text-amber-600 dark:text-amber-400" : "text-zinc-500"}`}>· oldest {f.oldest}d</span>}
          </LegendChip>
        ))}
        <span className="mx-1 hidden h-4 w-px bg-zinc-700 sm:block" aria-hidden="true" />
        <LegendChip id="todo" active={active} onPick={pick} dot={<span className="h-2 w-2 shrink-0 rounded-full bg-zinc-500" />}>
          <span>To do</span><span className="font-semibold text-zinc-200 tabular-nums">{todo}</span>
        </LegendChip>
        <LegendChip id="done" active={active} onPick={pick} dot={<span className="h-2 w-2 shrink-0 rounded-full bg-green-500" />}>
          <span>Done this week</span><span className="font-semibold text-zinc-200 tabular-nums">{done}</span>
        </LegendChip>
      </div>
    </section>
  );
}

function LegendChip({ id, active, onPick, dot, children }: { id: Step; active: Step | null; onPick: (s: Step) => void; dot: React.ReactNode; children: React.ReactNode }) {
  const on = active === id;
  return (
    <button
      onClick={() => onPick(id)}
      aria-pressed={on}
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors cursor-pointer ${on ? "bg-blue-600/15 text-zinc-200 ring-1 ring-blue-500/60" : "hover:bg-zinc-800"}`}
      data-testid={`step-${id}`}
    >
      {dot}
      {children}
    </button>
  );
}

/* ── Attention cards: a count and the top few issues, each opens ── */

function AttentionCard({ title, hint, testId, items, detail, warn, loading = false, onSelectIssue }: {
  title: string;
  hint: string;
  testId: string;
  items: Issue[];
  detail: (i: Issue) => string;
  warn?: (i: Issue) => boolean;
  loading?: boolean;
  onSelectIssue: (key: string) => void;
}) {
  const quiet = !loading && items.length === 0;
  return (
    <section className="rounded-lg border border-zinc-700 bg-zinc-900/60 p-3 sm:p-4" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-2" title={hint}>
        <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">{title}</h3>
        <span className={`text-2xl font-semibold tabular-nums ${quiet ? "text-zinc-600" : "text-zinc-100"}`}>{loading ? "…" : items.length}</span>
      </div>
      <p className="mt-0.5 text-[11px] text-zinc-500">{hint}</p>
      {!loading && items.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {items.slice(0, CARD_ROWS).map((i) => (
            <li key={i.id}>
              <button
                onClick={() => onSelectIssue(i.key)}
                className="flex w-full min-w-0 items-center gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-zinc-800 cursor-pointer"
                title={i.summary}
              >
                <span className="shrink-0 font-mono text-blue-400">{i.key}</span>
                <span className="min-w-0 flex-1 truncate text-zinc-400">{i.summary}</span>
                <span className={`shrink-0 tabular-nums ${warn?.(i) ? "text-red-400" : "text-zinc-500"}`}>{detail(i)}</span>
              </button>
            </li>
          ))}
          {items.length > CARD_ROWS && <li className="px-1.5 pt-0.5 text-[11px] text-zinc-500">+{items.length - CARD_ROWS} more</li>}
        </ul>
      )}
    </section>
  );
}

/* ── Done this week: per-day bars (today in the accent) and the change against last week ── */

function DoneCard({ done, lastWeek }: { done: Issue[]; lastWeek: number }) {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - 6 * DAY_MS;
  const days = Array.from({ length: 7 }, (_, k) => ({ at: start + k * DAY_MS, count: 0 }));
  for (const i of done) {
    const k = Math.floor((doneAt(i) - start) / DAY_MS);
    if (k >= 0 && k < 7) days[k].count++;
  }
  const max = Math.max(1, ...days.map((d) => d.count));
  const delta = done.length - lastWeek;
  const dayName = (at: number, style: "narrow" | "long") => new Date(at).toLocaleDateString(undefined, { weekday: style });

  return (
    <section className="rounded-lg border border-zinc-700 bg-zinc-900/60 p-3 sm:p-4" data-testid="card-done">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Done this week</h3>
        <span className="text-2xl font-semibold tabular-nums text-zinc-100">{done.length}</span>
      </div>
      <p className="mt-0.5 text-[11px] text-zinc-500" data-testid="done-delta">
        {delta === 0 ? "Same as last week" : `${delta > 0 ? "↑" : "↓"} ${Math.abs(delta)} vs last week (${lastWeek})`}
      </p>
      <div className="mt-2 grid grid-cols-7 items-end gap-0.5" role="img" aria-label={`Done per day: ${days.map((d) => `${dayName(d.at, "long")} ${d.count}`).join(", ")}`}>
        {days.map((d, k) => (
          <div key={d.at} className="flex flex-col items-center gap-1" title={`${new Date(d.at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}: ${d.count} done`}>
            <div className="flex h-8 w-full items-end justify-center">
              {d.count > 0 ? (
                <div className={`w-full max-w-4 rounded-t ${k === 6 ? "bg-blue-500" : "bg-zinc-600"}`} style={{ height: `${Math.max(12, (d.count / max) * 100)}%` }} />
              ) : (
                <div className="h-px w-full max-w-4 bg-zinc-700" />
              )}
            </div>
            <span className={`text-[10px] ${k === 6 ? "text-zinc-300" : "text-zinc-600"}`}>{dayName(d.at, "narrow")}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
