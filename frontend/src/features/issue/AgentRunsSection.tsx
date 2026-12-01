import { useMemo, useState } from "react";
import { Icon } from "../../components/ui/Icon";
import { timeAgo } from "../../lib/format";
import type { IssueComment } from "../../types";
import { AgentRunChip, agentRunMeta, agentRunTimeline } from "./IssueContext";
import type { AgentRunEvent } from "./IssueContext";

/* ── Agent run in the issue panel ──
 * The bot's comments, read as a timeline: where the run is now, its PRs and branch, and what QA
 * found (each test, with the reason when it failed). Built from comments the panel already loads.
 */

const runNumber = (url?: string) => url?.match(/runs\/(\d+)/)?.[1];

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300">
      {children} <span aria-hidden="true">↗</span>
    </a>
  );
}

function CopyBranch({ branch }: { branch: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => navigator.clipboard?.writeText(branch).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }, () => {})}
      className="inline-flex min-w-0 items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300 hover:border-zinc-600 cursor-pointer"
      title="Copy branch name"
    >
      <span className="truncate">{branch}</span>
      <Icon name={copied ? "check" : "copy"} className="h-3 w-3 shrink-0 text-zinc-500" />
    </button>
  );
}

function Details({ ev }: { ev: AgentRunEvent }) {
  const failing = ev.tests.some((t) => t.ok === false);
  const [showTests, setShowTests] = useState(failing);
  return (
    <div className="space-y-2 text-xs" data-testid="agent-run-details">
      {ev.summary && <p className="text-zinc-300">{ev.summary}</p>}
      {ev.reason && <p className="text-amber-400">Reason: <span className="text-zinc-300">{ev.reason}</span></p>}
      {ev.prs.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-zinc-500">PRs</span>
          {ev.prs.map((pr) => <ExternalLink key={pr.href} href={pr.href}>{pr.text.length < 48 ? pr.text : `PR #${pr.href.match(/pull\/(\d+)/)?.[1]}`}</ExternalLink>)}
        </div>
      )}
      {(ev.branch || ev.tasks) && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {ev.branch && <><span className="text-zinc-500">Branch</span>{ev.branch.split(/,\s*/).map((b) => <CopyBranch key={b} branch={b} />)}</>}
          {ev.tasks && <span className="text-zinc-500">Tasks <span className="text-zinc-300">{ev.tasks}</span></span>}
        </div>
      )}
      {ev.tests.length > 0 && (
        <div>
          <button onClick={() => setShowTests((v) => !v)} className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-200 cursor-pointer" aria-expanded={showTests}>
            <Icon name={showTests ? "chevron-down" : "chevron-right"} className="h-3.5 w-3.5" />
            {ev.testsHeading || `Tests (${ev.tests.length})`}
          </button>
          {showTests && (
            <ul className="mt-1.5 space-y-1 pl-1" data-testid="agent-run-tests">
              {ev.tests.map((t, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Icon name={t.ok === false ? "x" : "check"} className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${t.ok === false ? "text-red-400" : t.ok ? "text-green-400" : "text-zinc-500"}`} />
                  <span className="min-w-0 text-zinc-300">
                    {t.text}
                    {t.reason && <span className="text-zinc-500"> — {t.reason}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {ev.reviewUrl && <div><ExternalLink href={ev.reviewUrl}>QA results</ExternalLink></div>}
    </div>
  );
}

function StepRow({ ev, open, onToggle }: { ev: AgentRunEvent; open: boolean; onToggle: () => void }) {
  const meta = agentRunMeta(ev.stage);
  const now = Date.now();
  return (
    <li className="relative pl-5" data-testid="agent-run-step">
      <span className={`absolute left-0 top-1.5 h-2 w-2 rounded-full ${meta.tone}`} aria-hidden="true" />
      <div className="flex min-w-0 items-baseline gap-2">
        <button onClick={onToggle} className="flex min-w-0 flex-1 items-baseline gap-2 text-left cursor-pointer" aria-expanded={open}>
          <span className="min-w-0 truncate text-sm text-zinc-200">{ev.title}</span>
          {ev.repeats > 1 && <span className="shrink-0 text-[11px] text-zinc-500" title={`Reported ${ev.repeats} times`}>×{ev.repeats}</span>}
        </button>
        {ev.runUrl && (
          <a href={ev.runUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 text-[11px] text-zinc-500 hover:text-blue-300">
            run {runNumber(ev.runUrl)}
          </a>
        )}
        <span className="w-12 shrink-0 text-right text-[11px] text-zinc-500" title={ev.at ? new Date(ev.at).toLocaleString() : undefined}>
          {ev.at ? timeAgo(Date.parse(ev.at), now) : ""}
        </span>
      </div>
      {open && <div className="mt-1.5 pb-1"><Details ev={ev} /></div>}
    </li>
  );
}

export function AgentRunsSection({ comments }: { comments: IssueComment[] }) {
  const timeline = useMemo(() => agentRunTimeline(comments), [comments]);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  if (!timeline.length) return null;
  const latest = timeline[0];
  const run = timeline.find((e) => e.runUrl)?.runUrl;
  // The PRs of the latest implementation, so they're one click away whatever step is newest.
  const prs = timeline.find((e) => e.prs.length)?.prs ?? [];
  const isOpen = (ev: AgentRunEvent) => (ev === latest ? !openIds.has(`closed:${ev.id}`) : openIds.has(ev.id));
  const toggle = (ev: AgentRunEvent) => setOpenIds((prev) => {
    const next = new Set(prev);
    const key = ev === latest ? `closed:${ev.id}` : ev.id;
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3" data-testid="agent-run-card">
      <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="text-sm font-medium text-zinc-200">Agent run</span>
        <AgentRunChip stage={latest.stage} />
        {run && <ExternalLink href={run}>Run #{runNumber(run)}</ExternalLink>}
        <span className="ml-auto text-zinc-500">{timeline.length} {timeline.length === 1 ? "step" : "steps"}</span>
      </div>
      {prs.length > 0 && (
        <div className="-mt-1 mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" data-testid="agent-run-prs">
          <span className="text-zinc-500">PRs</span>
          {prs.map((pr) => <ExternalLink key={pr.href} href={pr.href}>{pr.text.length < 48 ? pr.text : `PR #${pr.href.match(/pull\/(\d+)/)?.[1]}`}</ExternalLink>)}
        </div>
      )}
      <ol className="space-y-2.5">
        {timeline.map((ev) => <StepRow key={ev.id} ev={ev} open={isOpen(ev)} onToggle={() => toggle(ev)} />)}
      </ol>
    </section>
  );
}
