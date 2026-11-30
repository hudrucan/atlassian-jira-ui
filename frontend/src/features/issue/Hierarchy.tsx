import { useQuery } from "@tanstack/react-query";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { API, CACHE_DETAIL } from "../../lib/api";
import type { Issue, IssueDetail, JiraUser, RelatedIssue, StatusCategory } from "../../types";

/* ── Epic / hierarchy / links ── */

export function RelatedIssueRow({ issue, onOpen, assignee }: { issue: RelatedIssue; onOpen?: (key: string) => void; assignee?: JiraUser | null }) {
  return (
    <button
      onClick={() => onOpen?.(issue.key)}
      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-zinc-800 cursor-pointer"
      data-testid="related-issue"
    >
      {issue.type?.iconUrl ? <img src={issue.type.iconUrl} alt="" title={issue.type.name} className="h-4 w-4 shrink-0" /> : null}
      <span className="shrink-0 font-mono text-xs text-blue-400">{issue.key}</span>
      <span className={`min-w-0 flex-1 truncate ${issue.status?.category === "done" ? "text-zinc-500 line-through" : "text-zinc-200"}`}>{issue.summary}</span>
      {assignee?.avatarUrl && <img src={assignee.avatarUrl} alt={assignee.displayName} title={assignee.displayName} className="h-5 w-5 shrink-0 rounded-full" />}
      <span className="shrink-0"><StatusBadge status={issue.status?.name} category={issue.status?.category} /></span>
    </button>
  );
}

export function ChildIssues({ issueKey, onOpen }: { issueKey: string; onOpen?: (key: string) => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["children", issueKey],
    queryFn: async () => {
      const res = await fetch(`${API}/api/issues/${issueKey}/children`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ issues: Issue[]; truncated: boolean; progress: Record<StatusCategory, number> }>;
    },
    staleTime: CACHE_DETAIL,
  });

  if (isLoading) return <p className="text-xs text-zinc-500">Loading child issues…</p>;
  const issues = data?.issues ?? [];
  if (!issues.length) return null;

  const p = data!.progress;
  const total = issues.length;
  const pct = (n: number) => `${(n / total) * 100}%`;

  return (
    <div data-testid="child-issues">
      <div className="mb-1.5 flex items-center justify-between text-xs text-zinc-500">
        <label>Child issues ({total}{data!.truncated ? "+" : ""})</label>
        <span>{Math.round((p.done / total) * 100)}% done</span>
      </div>
      <div
        className="mb-2 flex h-1.5 overflow-hidden rounded-full bg-zinc-800"
        role="progressbar"
        aria-label="Child issues done"
        aria-valuenow={p.done}
        aria-valuemax={total}
        title={`${p.done} done · ${p.indeterminate} in progress · ${p.new} to do`}
      >
        <div className="bg-green-600" style={{ width: pct(p.done) }} />
        <div className="bg-blue-600" style={{ width: pct(p.indeterminate) }} />
      </div>
      <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-900/50 p-1">
        {issues.map((i) => (
          <RelatedIssueRow key={i.key} issue={{ key: i.key, summary: i.summary, status: i.status, type: i.type }} assignee={i.assignee} onOpen={onOpen} />
        ))}
      </div>
    </div>
  );
}

export function LinkedIssues({ links, onOpen }: { links: NonNullable<IssueDetail["links"]>; onOpen?: (key: string) => void }) {
  if (!links.length) return null;
  const groups = new Map<string, RelatedIssue[]>();
  for (const l of links) groups.set(l.relation, [...(groups.get(l.relation) ?? []), l.issue]);
  return (
    <div data-testid="linked-issues">
      <label className="mb-1.5 block text-xs text-zinc-500">Linked issues ({links.length})</label>
      <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/50 p-1">
        {[...groups.entries()].map(([relation, issues]) => (
          <div key={relation}>
            <p className="px-2 pt-1 text-[11px] font-medium uppercase tracking-wide text-zinc-500">{relation}</p>
            {issues.map((i) => <RelatedIssueRow key={i.key} issue={i} onOpen={onOpen} />)}
          </div>
        ))}
      </div>
    </div>
  );
}
