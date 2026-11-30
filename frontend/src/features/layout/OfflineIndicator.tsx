import { useEffect, useState } from "react";
import type { SyncResult } from "../../lib/offline";

export function OfflineIndicator({
  isOnline,
  queueCount,
  syncing,
  lastSyncResult,
  onSync,
  onDismiss,
}: {
  isOnline: boolean;
  queueCount: number;
  syncing: boolean;
  lastSyncResult: SyncResult | null;
  onSync: () => void;
  onDismiss: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);

  // Reset dismissed state when going offline
  useEffect(() => {
    if (!isOnline) setDismissed(false);
  }, [isOnline]);

  // Sync result banner
  if (lastSyncResult && lastSyncResult.total > 0) {
    const allOk = lastSyncResult.failed === 0;
    return (
      <div
        className={`flex items-center justify-between gap-2 px-4 py-2 text-sm ${
          allOk ? "bg-green-900/80 text-green-200" : "bg-yellow-900/80 text-yellow-200"
        }`}
        role="status"
        aria-label="Sync result"
      >
        <span>
          {allOk
            ? `Synced ${lastSyncResult.succeeded} offline change${lastSyncResult.succeeded !== 1 ? "s" : ""} successfully`
            : `Synced ${lastSyncResult.succeeded}/${lastSyncResult.total} — ${lastSyncResult.failed} failed: ${lastSyncResult.errors[0]}`}
        </span>
        <button
          onClick={onDismiss}
          className="rounded px-2 py-0.5 text-xs hover:bg-white/10 cursor-pointer"
          aria-label="Dismiss sync result"
        >
          ✕
        </button>
      </div>
    );
  }

  // Offline banner
  if (!isOnline && !dismissed) {
    return (
      <div
        className="flex items-center justify-between gap-2 bg-amber-900/80 px-4 py-2 text-sm text-amber-200"
        role="alert"
        aria-label="Offline mode"
      >
        <span className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-amber-400 animate-pulse" aria-hidden="true" />
          You are offline — changes will be queued and synced when reconnected
          {queueCount > 0 && (
            <span className="ml-1 rounded-full bg-amber-800 px-2 py-0.5 text-xs font-medium">
              {queueCount} queued
            </span>
          )}
        </span>
        <button
          onClick={() => setDismissed(true)}
          className="rounded px-2 py-0.5 text-xs hover:bg-white/10 cursor-pointer"
          aria-label="Dismiss offline banner"
        >
          ✕
        </button>
      </div>
    );
  }

  // Online with queued items (shouldn't normally happen, but show sync button)
  if (isOnline && queueCount > 0) {
    return (
      <div
        className="flex items-center justify-between gap-2 bg-blue-900/80 px-4 py-2 text-sm text-blue-200"
        role="status"
      >
        <span>
          {syncing ? "Syncing offline changes..." : `${queueCount} offline change${queueCount !== 1 ? "s" : ""} pending`}
        </span>
        {!syncing && (
          <button
            onClick={onSync}
            className="rounded bg-blue-700 px-2 py-0.5 text-xs font-medium hover:bg-blue-600 cursor-pointer"
            aria-label="Sync offline changes"
          >
            Sync now
          </button>
        )}
      </div>
    );
  }

  // Online badge in header (small dot)
  return null;
}
