import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { SearchableSelect } from "../../components/ui/SearchableSelect";
import { FALLBACK_PRIORITIES } from "../issue/IssueDetailPanel";
import { API, CACHE_STATIC } from "../../lib/api";
import type { IssueDetail, JiraPriority, ProjectMember } from "../../types";

/* ── End Create Project Modal ────────────────────────────────────── */

/* ── Bulk Action Bar ── */

export interface BulkActionResult {
  total: number;
  succeeded: number;
  failed: number;
}

export function BulkActionBar({
  selectedIds,
  onDeselect,
  project,
}: {
  selectedIds: Set<string>;
  onDeselect: () => void;
  project: string;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkActionResult | null>(null);

  const { data: priorities } = useQuery({
    queryKey: ["priorities"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/priorities`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraPriority[]>;
    },
    staleTime: CACHE_STATIC,
  });

  const { data: members } = useQuery({
    queryKey: ["members", project],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects/${project}/members`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ProjectMember[]>;
    },
    enabled: !!project,
    staleTime: CACHE_STATIC,
  });

  const showResult = (r: BulkActionResult) => {
    setResult(r);
    setTimeout(() => setResult(null), 3000);
  };

  const handleBulkTransition = async (transitionName: string) => {
    setBusy(true);
    const keys = [...selectedIds];
    const results = await Promise.allSettled(
      keys.map(async (key) => {
        const detailRes = await fetch(`${API}/api/issues/${key}`);
        if (!detailRes.ok) throw new Error(`Failed to fetch ${key}`);
        const detail = (await detailRes.json()) as IssueDetail;
        const transition = detail.transitions.find(
          (t) => t.name.toLowerCase() === transitionName.toLowerCase(),
        );
        if (!transition) throw new Error(`No transition "${transitionName}" for ${key}`);
        const res = await fetch(`${API}/api/issues/${key}/transition`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transition_id: transition.id }),
        });
        if (!res.ok) throw new Error(`Transition failed for ${key}`);
      }),
    );
    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    showResult({ total: keys.length, succeeded, failed: keys.length - succeeded });
    queryClient.invalidateQueries({ queryKey: ["issues"] });
    setBusy(false);
  };

  const handleBulkAssign = async (accountId: string) => {
    setBusy(true);
    const keys = [...selectedIds];
    const results = await Promise.allSettled(
      keys.map(async (key) => {
        const res = await fetch(`${API}/api/issues/${key}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assignee: accountId || null }),
        });
        if (!res.ok) throw new Error(`Assign failed for ${key}`);
      }),
    );
    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    showResult({ total: keys.length, succeeded, failed: keys.length - succeeded });
    queryClient.invalidateQueries({ queryKey: ["issues"] });
    setBusy(false);
  };

  const handleBulkPriority = async (priorityName: string) => {
    setBusy(true);
    const keys = [...selectedIds];
    const results = await Promise.allSettled(
      keys.map(async (key) => {
        const res = await fetch(`${API}/api/issues/${key}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ priority: priorityName }),
        });
        if (!res.ok) throw new Error(`Priority failed for ${key}`);
      }),
    );
    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    showResult({ total: keys.length, succeeded, failed: keys.length - succeeded });
    queryClient.invalidateQueries({ queryKey: ["issues"] });
    setBusy(false);
  };

  if (selectedIds.size === 0) return null;

  const COMMON_TRANSITIONS = ["To Do", "In Progress", "Done"];

  return (
    <div
      className="fixed bottom-0 inset-x-0 z-40 border-t border-zinc-700 bg-zinc-900/95 backdrop-blur-sm px-4 py-3 shadow-lg"
      role="toolbar"
      aria-label="Bulk actions"
    >
      <div className="mx-auto max-w-7xl flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
        <span className="text-sm font-medium text-zinc-200 shrink-0">
          {selectedIds.size} selected
        </span>

        {busy ? (
          <span className="text-sm text-zinc-400">Processing...</span>
        ) : (
          <>
            {/* Transition */}
            <SearchableSelect
              ariaLabel="Bulk transition"
              value=""
              onChange={(v) => { if (v) handleBulkTransition(v); }}
              options={COMMON_TRANSITIONS.map((t) => ({ value: t, label: t }))}
              placeholder="Transition..."
              clearable={false}
              disabled={busy}
            />

            {/* Assign */}
            <SearchableSelect
              ariaLabel="Bulk assign"
              value=""
              onChange={(v) => { if (v !== "") handleBulkAssign(v); }}
              options={[
                { value: "__unassign__", label: "Unassigned" },
                ...(members || []).filter((m) => m.active).map((m) => ({ value: m.accountId, label: m.displayName })),
              ]}
              placeholder="Assign..."
              disabled={busy || !project}
            />

            {/* Priority */}
            <SearchableSelect
              ariaLabel="Bulk priority"
              value=""
              onChange={(v) => { if (v) handleBulkPriority(v); }}
              options={(priorities || FALLBACK_PRIORITIES.map((p) => ({ id: p, name: p, iconUrl: "" }))).map((p) => ({ value: p.name, label: p.name }))}
              placeholder="Priority..."
              clearable={false}
              disabled={busy}
            />
          </>
        )}

        {result && (
          <span className={`text-sm ${result.failed > 0 ? "text-yellow-400" : "text-green-400"}`}>
            {result.succeeded}/{result.total} succeeded{result.failed > 0 ? `, ${result.failed} failed` : ""}
          </span>
        )}

        <button
          onClick={onDeselect}
          className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer sm:ml-auto"
          aria-label="Deselect all"
        >
          Deselect all
        </button>
      </div>
    </div>
  );
}
