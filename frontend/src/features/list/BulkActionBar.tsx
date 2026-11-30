import { useAssignableUsers } from "../../lib/users";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { SearchableSelect } from "../../components/ui/SearchableSelect";
import { FALLBACK_PRIORITIES } from "../issue/IssueDetailPanel";
import { API, CACHE_STATIC } from "../../lib/api";
import type { JiraPriority } from "../../types";

/* ── End Create Project Modal ────────────────────────────────────── */

/* ── Bulk Action Bar ── */

interface BulkTransitions {
  targets: { statusId: string; name: string; category: string; transitions: Record<string, string> }[];
  failed: string[];
}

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

  const assignable = useAssignableUsers(project || undefined);

  const showResult = (r: BulkActionResult) => {
    setResult(r);
    setTimeout(() => setResult(null), 3000);
  };

  // Target statuses come from each selected issue's own workflow (never a fixed list).
  const selectedKeys = [...selectedIds].sort();
  const { data: transitionData, isFetching: loadingTransitions } = useQuery({
    queryKey: ["bulk-transitions", selectedKeys],
    queryFn: async () => {
      const qs = new URLSearchParams(selectedKeys.map((k) => ["keys", k]));
      const res = await fetch(`${API}/api/issues/transitions?${qs}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<BulkTransitions>;
    },
    enabled: selectedKeys.length > 0,
  });
  const targets = transitionData?.targets ?? [];

  const handleBulkTransition = async (statusId: string) => {
    const target = targets.find((t) => t.statusId === statusId);
    if (!target) return;
    setBusy(true);
    const entries = Object.entries(target.transitions);
    const results = await Promise.allSettled(
      entries.map(async ([key, transitionId]) => {
        const res = await fetch(`${API}/api/issues/${key}/transition`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transition_id: transitionId }),
        });
        if (!res.ok) throw new Error(`Transition failed for ${key}`);
      }),
    );
    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    // Issues whose workflow can't reach this status count as not done.
    showResult({ total: selectedKeys.length, succeeded, failed: selectedKeys.length - succeeded });
    queryClient.invalidateQueries({ queryKey: ["issues"] });
    queryClient.invalidateQueries({ queryKey: ["bulk-transitions"] });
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
              options={targets.map((t) => {
                const n = Object.keys(t.transitions).length;
                return { value: t.statusId, label: n < selectedKeys.length ? `${t.name} (${n}/${selectedKeys.length})` : t.name };
              })}
              placeholder={loadingTransitions && !targets.length ? "Loading…" : "Move to…"}
              loading={loadingTransitions}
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
                ...assignable.options,
              ]}
              placeholder="Assign..."
              disabled={busy || !project}
              onSearch={assignable.setQuery}
              loading={assignable.loading}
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
