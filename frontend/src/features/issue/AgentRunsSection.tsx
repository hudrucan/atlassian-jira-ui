import { useMemo, useState } from "react";
import { Icon } from "../../components/ui/Icon";
import { timeAgo } from "../../lib/format";
import type { IssueComment } from "../../types";
import { AgentRunChip, agentRunMeta, agentRunTimeline } from "./IssueContext";
import type { AgentRunEvent } from "./IssueContext";

/* ── Agent runs in the issue panel (opt-in: Settings → Agent runs) ──
 * The bot's comments, read as a timeline: where the run is now, its PRs and branch, and what QA
 * found (each test, with the reason when it failed). Built from comments the panel already loads.
 * Phones: links are full-width chips and each step's meta sits on its own line.
 */

const runNumber = (url?: string) => url?.match(/runs\/(\d+)/)?.[1];

/** "PR #86108 (main-app)" → number and repo; falls back to the URL. */
function prParts(pr: { href: string; text: string }) {
  const number = pr.text.match(/#\d+/)?.[0] ?? `#${pr.href.match(/pull\/(\d+)/)?.[1] ?? ""}`;
  const repo = pr.text.match(/\(([^)]+)\)/)?.[1] ?? pr.href.match(/github\.com\/[^/]+\/([^/]+)/)?.[1] ?? "";
  return { number, repo };
}

/** A tappable link chip: full width on phones, inline from sm. */
function LinkChip({ href, children, testId }: { href: string; children: React.ReactNode; testId?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex w-full min-w-0 items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 sm:inline-flex sm:w-auto"
      data-testid={testId}
    >
      <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">{children}</span>
      <span className="shrink-0 text-zinc-500" aria-hidden="true">↗</span>
    </a>
  );
}

function PrChip({ pr }: { pr: { href: string; text: string } }) {
  const { number, repo } = prParts(pr);
  return (
    <LinkChip href={pr.href}>
      <Icon name="link" className="h-3.5 w-3.5 shrink-0 text-blue-400" />
      <span className="font-medium text-blue-300">PR {number}</span>
      {repo && <span className="truncate text-zinc-500">{repo}</span>}
    </LinkChip>
  );
}

function CopyBranch({ branch }: { branch: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => navigator.clipboard?.writeText(branch).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }, () => {})}
      className="flex w-full min-w-0 items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-300 hover:border-zinc-600 cursor-pointer sm:inline-flex sm:w-auto"
      title="Copy branch name"
    >
      <span className="min-w-0 flex-1 truncate text-left">{branch}</span>
      <Icon name={copied ? "check" : "copy"} className="h-3 w-3 shrink-0 text-zinc-500" />
    </button>
  );
}

/** One step's details; PRs already shown at the top of the card are not repeated. */
function Details({ ev, shownPrs }: { ev: AgentRunEvent; shownPrs: Set<string> }) {
  const failing = ev.tests.some((t) => t.ok === false);
  const [showTests, setShowTests] = useState(failing);
  const prs = ev.prs.filter((p) => !shownPrs.has(p.href));
  const branches = ev.branch ? ev.branch.split(/,\s*/) : [];
  return (
    <div className="space-y-2.5 text-xs" data-testid="agent-run-details">
      {ev.summary && <p className="text-zinc-300">{ev.summary}</p>}
      {ev.reason && <p className="text-zinc-300"><span className="text-amber-400">Reason</span> · {ev.reason}</p>}
      {prs.length > 0 && (
        <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap">
          {prs.map((pr) => <PrChip key={pr.href} pr={pr} />)}
        </div>
      )}
      {branches.length > 0 && (
        <div className="space-y-1">
          <span className="text-zinc-500">{branches.length > 1 ? "Branches" : "Branch"}</span>
          <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap">
            {branches.map((b) => <CopyBranch key={b} branch={b} />)}
          </div>
        </div>
      )}
      {ev.tasks && <p className="text-zinc-500">Tasks <span className="text-zinc-300">{ev.tasks}</span></p>}
      {ev.tests.length > 0 && (
        <div>
          <button onClick={() => setShowTests((v) => !v)} className="inline-flex items-center gap-1 py-0.5 text-zinc-400 hover:text-zinc-200 cursor-pointer" aria-expanded={showTests}>
            <Icon name={showTests ? "chevron-down" : "chevron-right"} className="h-3.5 w-3.5" />
            {ev.testsHeading || `Tests (${ev.tests.length})`}
          </button>
          {showTests && (
            <ul className="mt-1.5 space-y-1.5 pl-1" data-testid="agent-run-tests">
              {ev.tests.map((t, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Icon name={t.ok === false ? "x" : "check"} className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${t.ok === false ? "text-red-400" : t.ok ? "text-green-400" : "text-zinc-500"}`} />
                  <span className="min-w-0 text-zinc-300">
                    {t.text}
                    {t.reason && <span className="block text-zinc-500 sm:inline"><span className="hidden sm:inline"> — </span>{t.reason}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {ev.reviewUrl && (
        <div className="flex">
          <LinkChip href={ev.reviewUrl}>
            <Icon name="check" className="h-3.5 w-3.5 shrink-0 text-zinc-400" /> QA results
          </LinkChip>
        </div>
      )}
    </div>
  );
}

function StepRow({ ev, open, onToggle, shownPrs }: { ev: AgentRunEvent; open: boolean; onToggle: () => void; shownPrs: Set<string> }) {
  const meta = agentRunMeta(ev.stage);
  const now = Date.now();
  const run = runNumber(ev.runUrl);
  return (
    <li className="relative pl-5" data-testid="agent-run-step">
      <span className={`absolute left-0 top-[7px] h-2 w-2 rounded-full ${meta.tone}`} aria-hidden="true" />
      <div className="flex min-w-0 items-start gap-2">
        <button onClick={onToggle} className="flex min-w-0 flex-1 flex-col items-start text-left cursor-pointer sm:flex-row sm:items-baseline sm:gap-2" aria-expanded={open}>
          <span className="max-w-full truncate text-sm text-zinc-200">{ev.title}</span>
          {/* Phones: run and repeats on a second line; wider: beside the title. */}
          <span className="flex items-baseline gap-2 text-[11px] text-zinc-500">
            {run && <span>run {run}</span>}
            {ev.repeats > 1 && <span title={`Reported ${ev.repeats} times`}>×{ev.repeats}</span>}
          </span>
        </button>
        <span className="shrink-0 pt-0.5 text-right text-[11px] text-zinc-500" title={ev.at ? new Date(ev.at).toLocaleString() : undefined}>
          {ev.at ? timeAgo(Date.parse(ev.at), now) : ""}
        </span>
      </div>
      {open && <div className="mt-2 pb-1"><Details ev={ev} shownPrs={shownPrs} /></div>}
    </li>
  );
}

export function AgentRunsSection({ comments }: { comments: IssueComment[] }) {
  const timeline = useMemo(() => agentRunTimeline(comments), [comments]);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  if (!timeline.length) return null;
  const latest = timeline[0];
  const run = timeline.find((e) => e.runUrl)?.runUrl;
  // The PRs of the latest implementation, one click away whatever step is newest.
  const prs = timeline.find((e) => e.prs.length)?.prs ?? [];
  const shownPrs = new Set(prs.map((p) => p.href));
  // Only the latest QA step starts open: implementation steps' PRs are already at the top.
  const openByDefault = (ev: AgentRunEvent) => ev === latest && (ev.stage === "qa-passed" || ev.stage === "qa-exception");
  const isOpen = (ev: AgentRunEvent) => openIds.has(ev.id) !== openByDefault(ev);
  const toggle = (ev: AgentRunEvent) => setOpenIds((prev) => {
    const next = new Set(prev);
    if (next.has(ev.id)) next.delete(ev.id); else next.add(ev.id);
    return next;
  });

  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3" data-testid="agent-run-card">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-zinc-200">Agent runs</span>
        <AgentRunChip stage={latest.stage} />
        <span className="ml-auto text-xs text-zinc-500">{timeline.length} {timeline.length === 1 ? "step" : "steps"}</span>
      </div>
      {(run || prs.length > 0) && (
        <div className="mt-2.5 flex flex-col gap-1.5 sm:flex-row sm:flex-wrap" data-testid="agent-run-prs">
          {run && (
            <LinkChip href={run}>
              <Icon name="refresh" className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="font-medium">Run #{runNumber(run)}</span>
            </LinkChip>
          )}
          {prs.map((pr) => <PrChip key={pr.href} pr={pr} />)}
        </div>
      )}
      <ol className="mt-3 space-y-3 border-t border-zinc-800 pt-3">
        {timeline.map((ev) => <StepRow key={ev.id} ev={ev} open={isOpen(ev)} onToggle={() => toggle(ev)} shownPrs={shownPrs} />)}
      </ol>
    </section>
  );
}
