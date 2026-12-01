import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { API, CACHE_LIST } from "../../lib/api";
import type { AdfNode, IssueComment, NotificationEvent } from "../../types";

/* ── Issue context shared by Home ("My work") and the issue panel ──
 * Agent run step, due date, days in the current status and who has worked on an issue.
 * Agent run comes from the bot's comments (already loaded); status-since and people from
 * GET /api/issues/activity (one call for many issues, cached).
 */

export type Person = { accountId: string; displayName: string; avatarUrl: string };
export type Activity = { since?: string; people: Person[] };
export type AgentRunStage = "implementing" | "pr-ready" | "qa-passed" | "qa-exception";

const AGENT_RUN: { stage: AgentRunStage; match: RegExp; label: string; tone: string }[] = [
  { stage: "qa-exception", match: /QA exception|QA failed/i, label: "QA exception", tone: "bg-amber-500" },
  { stage: "qa-passed", match: /^QA passed/i, label: "QA passed", tone: "bg-green-500" },
  { stage: "pr-ready", match: /Automated implementation complete/i, label: "PR ready", tone: "bg-blue-500" },
  { stage: "implementing", match: /Automated implementation started/i, label: "Implementing", tone: "bg-zinc-400" },
];

/** Agent run step named by a bot comment's opening text (emoji and punctuation ignored). */
export function agentRunStageOf(text: string): AgentRunStage | undefined {
  const clean = text.replace(/^[^A-Za-z]+/, "");
  return AGENT_RUN.find((a) => a.match.test(clean))?.stage;
}

/** Latest Agent run step per issue, from bot comments already in the notifications feed. */
export function agentRunStages(events: NotificationEvent[]): Map<string, AgentRunStage> {
  const out = new Map<string, AgentRunStage>();
  for (const e of [...events].sort((a, b) => b.epochMs - a.epochMs)) {
    const key = e.issue?.key;
    if (!key || out.has(key) || (e.type !== "comment" && e.type !== "mention")) continue;
    const stage = agentRunStageOf(e.excerpt || "");
    if (stage) out.set(key, stage);
  }
  return out;
}

function adfText(node: AdfNode | null | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.text ?? "";
  const inner = (node.content ?? []).map(adfText).join("");
  return ["paragraph", "heading", "listItem"].includes(node.type) ? inner + " " : inner;
}

function adfLinks(node: AdfNode | null | undefined, out: { href: string; text: string }[] = []) {
  if (!node) return out;
  const href = node.marks?.find((m) => m.type === "link")?.attrs?.href;
  if (typeof href === "string") out.push({ href, text: node.text ?? href });
  if (node.type === "inlineCard" && typeof node.attrs?.url === "string") out.push({ href: node.attrs.url as string, text: node.attrs.url as string });
  for (const c of node.content ?? []) adfLinks(c, out);
  return out;
}

export interface AgentRunSummary {
  stage: AgentRunStage;
  at: string | null;
  runUrl?: string;
  prs: { href: string; text: string }[];
}

/** The issue's Agent run state from its comments: latest step, plus the run and PRs it reported. */
export function agentRunFromComments(comments: IssueComment[]): AgentRunSummary | null {
  const sorted = [...comments].sort((a, b) => Date.parse(b.created ?? "") - Date.parse(a.created ?? ""));
  let summary: AgentRunSummary | null = null;
  for (const c of sorted) {
    const stage = agentRunStageOf(adfText(c.bodyAdf));
    if (!stage) continue;
    const links = adfLinks(c.bodyAdf);
    if (!summary) summary = { stage, at: c.created, prs: [] };
    summary.runUrl ??= links.find((l) => /runs\/\d+/.test(l.href))?.href;
    if (!summary.prs.length) summary.prs = links.filter((l) => /github\.com\/.+\/pull\/\d+/.test(l.href));
    if (summary.runUrl && summary.prs.length) break;
  }
  return summary;
}

export function AgentRunChip({ stage }: { stage: AgentRunStage }) {
  const a = AGENT_RUN.find((x) => x.stage === stage)!;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-zinc-700 px-1.5 py-0.5 text-[11px] text-zinc-300" title={`Agent run: ${a.label}`} data-testid="agent-run-chip">
      <span className={`h-1.5 w-1.5 rounded-full ${a.tone}`} aria-hidden="true" />
      {a.label}
    </span>
  );
}

const DAY_MS = 86_400_000;

/** Whole days from today to a yyyy-mm-dd date (negative: overdue). */
export function daysUntil(date: string, now = new Date()): number {
  const [y, m, d] = date.split("-").map(Number);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((new Date(y, m - 1, d).getTime() - today) / DAY_MS);
}

/** "Overdue 3d" (red), "Due today/in 2d" (amber), else the date (muted, unless `quiet`). */
export function DueChip({ date, quiet = false }: { date: string; quiet?: boolean }) {
  const days = daysUntil(date);
  const [text, tone] =
    days < 0 ? [`Overdue ${-days}d`, "text-red-400"]
      : days === 0 ? ["Due today", "text-amber-400"]
        : days <= 2 ? [`Due in ${days}d`, "text-amber-400"]
          : [`Due ${new Date(date + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" })}`, "text-zinc-500"];
  if (quiet && days > 2) return null;
  return <span className={`shrink-0 text-xs ${tone}`} title={`Due ${date}`} data-testid="due-chip">{text}</span>;
}

export function daysSince(iso: string): number {
  return Math.floor((Date.now() - Date.parse(iso)) / DAY_MS);
}

/** Days in the current status; from `min` days on, highlighted from a week. */
export function SinceChip({ since, min = 3 }: { since: string; min?: number }) {
  const days = daysSince(since);
  if (days < min) return null;
  return (
    <span className={`shrink-0 text-xs ${days >= 7 ? "text-amber-400" : "text-zinc-500"}`} title={`In this status since ${new Date(since).toLocaleDateString()}`} data-testid="since-chip">
      {days}d in status
    </span>
  );
}

export function PersonAvatar({ p }: { p: Person }) {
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
export function PeopleStack({ people, max = 4, className = "hidden sm:flex" }: { people: Person[]; max?: number; className?: string }) {
  if (!people.length) return null;
  const shown = people.slice(0, max);
  const more = people.length - shown.length;
  return (
    <span className={`shrink-0 items-center -space-x-1.5 ${className}`} aria-label={`Worked on by ${people.map((p) => p.displayName).join(", ")}`} data-testid="people-stack">
      {shown.map((p) => <PersonAvatar key={p.accountId} p={p} />)}
      {more > 0 && (
        <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-zinc-800 px-1 text-[10px] text-zinc-300 ring-2 ring-zinc-950">+{more}</span>
      )}
    </span>
  );
}

async function fetchActivity(ids: string[]): Promise<Record<string, Activity>> {
  const params = new URLSearchParams();
  ids.forEach((id) => params.append("ids", id));
  const res = await fetch(`${API}/api/issues/activity?${params}`);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

/** Activity for many issues in one call (Home). */
export function useActivity(ids: string[]) {
  const sorted = [...ids].sort();
  return useQuery({
    queryKey: ["issue-activity", sorted.join(",")],
    queryFn: () => fetchActivity(sorted),
    enabled: sorted.length > 0,
    staleTime: CACHE_LIST,
  });
}

/** Activity for one issue (the panel). Reuses Home's batch when it already holds this issue. */
export function useIssueActivity(issueId: string | undefined) {
  const queryClient = useQueryClient();
  const fromBatch = () => {
    if (!issueId) return undefined;
    for (const [key, data] of queryClient.getQueriesData<Record<string, Activity>>({ queryKey: ["issue-activity"] })) {
      if (data?.[issueId] && key[1] !== issueId) {
        return { data: { [issueId]: data[issueId] }, at: queryClient.getQueryState(key)?.dataUpdatedAt };
      }
    }
    return undefined;
  };
  const batch = fromBatch();
  const query = useQuery({
    queryKey: ["issue-activity", issueId ?? ""],
    queryFn: () => fetchActivity([issueId!]),
    enabled: !!issueId,
    staleTime: CACHE_LIST,
    initialData: batch?.data,
    initialDataUpdatedAt: batch?.at,
  });
  return issueId ? query.data?.[issueId] : undefined;
}
