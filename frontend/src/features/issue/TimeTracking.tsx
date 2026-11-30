import { useQuery } from "@tanstack/react-query";
import { API, CACHE_STATIC } from "../../lib/api";
import type { TimeTracking, WorklogEntry } from "../../types";

/* ── Time Tracking (read-only: estimate vs logged, work log) ── */

export function TimeTrackingBar({ timeTracking }: { timeTracking?: TimeTracking }) {
  if (!timeTracking) return null;
  const { originalEstimateSeconds, timeSpentSeconds, timeSpent, originalEstimate, remainingEstimate } = timeTracking;
  if (!originalEstimateSeconds && !timeSpentSeconds) return null;

  const percent = originalEstimateSeconds > 0
    ? Math.min(100, Math.round((timeSpentSeconds / originalEstimateSeconds) * 100))
    : 0;
  const overEstimate = originalEstimateSeconds > 0 && timeSpentSeconds > originalEstimateSeconds;

  return (
    <div data-testid="time-tracking-bar">
      <label className="block text-xs text-zinc-500 mb-1">Time Tracking</label>
      <div className="space-y-1">
        {originalEstimateSeconds > 0 && (
          <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div
              className={`h-full rounded-full transition-all ${overEstimate ? "bg-red-500" : "bg-blue-500"}`}
              style={{ width: `${Math.min(percent, 100)}%` }}
            />
          </div>
        )}
        <div className="flex justify-between text-xs text-zinc-400">
          <span data-testid="time-logged">Logged: {timeSpent || "0m"}</span>
          {originalEstimate && <span data-testid="time-estimated">Estimated: {originalEstimate}</span>}
          {remainingEstimate && <span>Remaining: {remainingEstimate}</span>}
        </div>
        {originalEstimateSeconds > 0 && (
          <span className="text-xs text-zinc-500" data-testid="time-percent">{percent}%</span>
        )}
      </div>
    </div>
  );
}

export function WorklogHistory({ issueKey }: { issueKey: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["worklogs", issueKey],
    queryFn: async () => {
      const res = await fetch(`${API}/api/issues/${issueKey}/worklog`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ worklogs: WorklogEntry[]; total: number }>;
    },
    enabled: !!issueKey,
    staleTime: CACHE_STATIC,
  });

  if (isLoading) return <p className="text-xs text-zinc-500">Loading work logs...</p>;
  if (!data?.worklogs?.length) return <p className="text-xs text-zinc-500" data-testid="no-worklogs">No work logged yet.</p>;

  return (
    <div data-testid="worklog-history">
      <label className="block text-xs text-zinc-500 mb-2">Work Log ({data.total} {data.total === 1 ? "entry" : "entries"})</label>
      <div className="space-y-2 max-h-48 overflow-y-auto">
        {data.worklogs.map((w) => (
          <div key={w.id} className="rounded border border-zinc-800 bg-zinc-900/50 p-2 text-xs" data-testid="worklog-entry">
            <div className="flex items-center justify-between">
              <span className="font-medium text-zinc-200">{w.timeSpent}</span>
              <span className="text-zinc-500">{w.created ? new Date(w.created).toLocaleDateString() : ""}</span>
            </div>
            {w.author?.displayName && (
              <span className="text-zinc-400">{w.author.displayName}</span>
            )}
            {w.comment && <p className="mt-1 text-zinc-400">{w.comment}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
