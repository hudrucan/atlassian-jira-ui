import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { API, CACHE_LIST } from "../../lib/api";
import type { AdfNode, IssueComment, NotificationEvent } from "../../types";

/* ── Issue context shared by Home ("My work") and the issue panel ──
 * Agent run step (opt-in), due date, days in the current status and who has worked on an issue.
 * Agent runs come from the automation bot's comments (already loaded); status-since and people from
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

/* ── Agent run timeline: each bot comment parsed into a step with its details ── */

export interface AgentRunTest {
  ok: boolean | null;
  text: string;
  reason?: string;
}

export interface AgentRunEvent {
  id: string;
  stage: AgentRunStage;
  title: string;
  at: string | null;
  summary?: string;
  runUrl?: string;
  reviewUrl?: string;
  prs: { href: string; text: string }[];
  branch?: string;
  tasks?: string;
  reason?: string;
  testsHeading?: string;
  tests: AgentRunTest[];
  /** Identical consecutive reports (the bot repeats "implementation complete" per turn). */
  repeats: number;
}

/** A paragraph's lines (split at hard breaks), each with its text and links. */
function adfLines(paragraph: AdfNode): { text: string; links: { href: string; text: string }[] }[] {
  const lines: AdfNode[][] = [[]];
  for (const n of paragraph.content ?? []) {
    if (n.type === "hardBreak") lines.push([]);
    else lines[lines.length - 1].push(n);
  }
  return lines.map((nodes) => ({
    text: nodes.map(adfText).join(""),
    links: nodes.flatMap((n) => adfLinks(n)),
  }));
}

// "<Bot name> run: Run #N" is matched by shape, so no product name lives in the code.
const FIELD = /^(Ticket|Action|\w+ run|PR\(s\)|Branch|Tasks completed|Reason)\s*:\s*(.*)$/i;

/** One Agent run bot comment as a timeline step (null if it isn't one). */
export function parseAgentRunComment(c: IssueComment): AgentRunEvent | null {
  const body = c.bodyAdf;
  const nodes = body?.content ?? [];
  const title = adfText(nodes.find((n) => n.type === "heading") ?? body).trim().replace(/^[^A-Za-z]+/, "");
  const stage = agentRunStageOf(title) ?? agentRunStageOf(adfText(body));
  if (!stage) return null;

  const shortTitle = (title.split(/\s{2,}|\n/)[0] || "Agent run").replace(/^Automated implementation/i, "Implementation");
  const ev: AgentRunEvent = { id: c.id, stage, title: shortTitle, at: c.created, prs: [], tests: [], repeats: 1 };
  let afterPrs = false;
  for (const node of nodes) {
    const text = adfText(node).replace(/\s+/g, " ").trim();
    if (node.type === "heading") {
      if (/^Tests?\b/i.test(text)) ev.testsHeading = text;
      continue;
    }
    if (node.type === "paragraph") {
      // Bot comments put several "Label: value" lines in one paragraph, split by hard breaks.
      for (const line of adfLines(node)) {
        const lineText = line.text.replace(/\s+/g, " ").trim();
        const field = lineText.match(FIELD);
        if (field) {
          const [, name, value] = field;
          afterPrs = /^PR/i.test(name);
          if (/^\w+ run$/i.test(name)) ev.runUrl ??= line.links.find((l) => /runs\/\d+/.test(l.href))?.href;
          else if (/^Branch/i.test(name)) ev.branch = value.replace(/`/g, "").trim();
          else if (/^Tasks/i.test(name)) ev.tasks = value.trim();
          else if (/^Reason/i.test(name)) ev.reason = value.trim();
          ev.prs.push(...line.links.filter((l) => /\/pull\/\d+/.test(l.href)));
          continue;
        }
        const review = line.links.find((l) => /qa-review|#qa/i.test(l.href) || /review the qa/i.test(l.text));
        if (review) {
          ev.reviewUrl = review.href;
          continue;
        }
        ev.runUrl ??= line.links.find((l) => /runs\/\d+/.test(l.href))?.href;
        const prLinks = line.links.filter((l) => /\/pull\/\d+/.test(l.href));
        if (prLinks.length) {
          ev.prs.push(...prLinks);
          continue;
        }
        if (!ev.summary && lineText && !/^_?Implemented automatically/i.test(lineText) && !/^\d+ task/i.test(lineText)) ev.summary = lineText;
      }
      continue;
    }
    if (node.type === "bulletList" || node.type === "orderedList") {
      for (const item of node.content ?? []) {
        const itemText = adfText(item).replace(/\s+/g, " ").trim();
        const itemLinks = adfLinks(item);
        const pr = itemLinks.filter((l) => /\/pull\/\d+/.test(l.href));
        if (pr.length || afterPrs) {
          ev.prs.push(...pr);
          continue;
        }
        const ok = /✅|\bPassed\b/i.test(itemText) ? true : /❌|\bFailed\b/i.test(itemText) ? false : null;
        const clean = itemText.replace(/^[✅❌\s]*(Passed|Failed)?\s*[—-]\s*/i, "").trim() || itemText;
        const [name, why] = clean.split(/\s+[—-]\s+_?Reason:\s*/i);
        ev.tests.push({ ok, text: name.trim(), reason: why?.replace(/_$/, "").trim() });
      }
      afterPrs = false;
    }
  }
  const seen = new Set<string>();
  ev.prs = ev.prs.filter((p) => !seen.has(p.href) && !!seen.add(p.href));
  return ev;
}

const sameReport = (a: AgentRunEvent, b: AgentRunEvent) =>
  a.stage === b.stage && a.title === b.title && a.branch === b.branch && a.runUrl === b.runUrl &&
  a.prs.map((p) => p.href).join() === b.prs.map((p) => p.href).join() && a.summary === b.summary;

/** The issue's Agent run timeline, newest first; identical consecutive reports are folded into one. */
export function agentRunTimeline(comments: IssueComment[]): AgentRunEvent[] {
  const events = comments
    .map(parseAgentRunComment)
    .filter((e): e is AgentRunEvent => !!e)
    .sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? ""));
  const out: AgentRunEvent[] = [];
  for (const e of events) {
    const last = out[out.length - 1];
    if (last && sameReport(last, e)) last.repeats += 1;
    else out.push(e);
  }
  return out;
}

export function agentRunMeta(stage: AgentRunStage) {
  return AGENT_RUN.find((x) => x.stage === stage)!;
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
