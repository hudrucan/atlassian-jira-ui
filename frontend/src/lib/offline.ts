import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

// ─── Offline Mode (12.1–12.5) ───────────────────────────────────────

export interface OfflineMutation {
  id: string;
  url: string;
  method: string;
  body: string;
  timestamp: number;
  description: string; // human-readable summary
}

export const OFFLINE_DB_NAME = "jira-ui-offline";

export const OFFLINE_STORE = "mutations";

export const OFFLINE_DB_VERSION = 1;

export function hasIndexedDB(): boolean {
  return typeof indexedDB !== "undefined";
}

export function openOfflineDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDB()) return reject(new Error("IndexedDB not available"));
    const req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE)) {
        db.createObjectStore(OFFLINE_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function addOfflineMutation(mutation: OfflineMutation): Promise<void> {
  if (!hasIndexedDB()) return;
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, "readwrite");
    tx.objectStore(OFFLINE_STORE).add(mutation);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function getAllOfflineMutations(): Promise<OfflineMutation[]> {
  if (!hasIndexedDB()) return [];
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, "readonly");
    const req = tx.objectStore(OFFLINE_STORE).getAll();
    req.onsuccess = () => { db.close(); resolve(req.result); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function removeOfflineMutation(id: string): Promise<void> {
  if (!hasIndexedDB()) return;
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, "readwrite");
    tx.objectStore(OFFLINE_STORE).delete(id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function clearOfflineMutations(): Promise<void> {
  if (!hasIndexedDB()) return;
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, "readwrite");
    tx.objectStore(OFFLINE_STORE).clear();
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  return isOnline;
}

export interface SyncResult {
  total: number;
  succeeded: number;
  failed: number;
  errors: string[];
}

export function useOfflineQueue() {
  const [queueCount, setQueueCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<SyncResult | null>(null);
  const isOnline = useOnlineStatus();
  const queryClient = useQueryClient();

  // Refresh queue count
  const refreshCount = useCallback(async () => {
    try {
      const mutations = await getAllOfflineMutations();
      setQueueCount(mutations.length);
    } catch {
      setQueueCount(0);
    }
  }, []);

  useEffect(() => { refreshCount(); }, [refreshCount]);

  // Queue a mutation for later sync
  const queueMutation = useCallback(async (
    url: string,
    method: string,
    body: unknown,
    description: string
  ) => {
    const mutation: OfflineMutation = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      url,
      method,
      body: JSON.stringify(body),
      timestamp: Date.now(),
      description,
    };
    await addOfflineMutation(mutation);
    await refreshCount();
  }, [refreshCount]);

  // Sync all queued mutations
  const syncQueue = useCallback(async (): Promise<SyncResult> => {
    setSyncing(true);
    const mutations = await getAllOfflineMutations();
    const result: SyncResult = { total: mutations.length, succeeded: 0, failed: 0, errors: [] };

    // Process in order (FIFO)
    for (const m of mutations) {
      try {
        const res = await fetch(m.url, {
          method: m.method,
          headers: { "Content-Type": "application/json" },
          body: m.body,
        });
        if (!res.ok) {
          throw new Error(`${m.description}: HTTP ${res.status}`);
        }
        await removeOfflineMutation(m.id);
        result.succeeded++;
      } catch (err) {
        result.failed++;
        result.errors.push(err instanceof Error ? err.message : `${m.description}: Unknown error`);
      }
    }

    await refreshCount();
    setSyncing(false);
    setLastSyncResult(result);

    // Invalidate queries to refresh data
    if (result.succeeded > 0) {
      queryClient.invalidateQueries({ queryKey: ["issues"] });
      queryClient.invalidateQueries({ queryKey: ["issue"] });
    }

    return result;
  }, [refreshCount, queryClient]);

  // Auto-sync when coming back online
  useEffect(() => {
    if (isOnline && queueCount > 0 && !syncing) {
      syncQueue();
    }
  }, [isOnline, queueCount, syncing, syncQueue]);

  const dismissSyncResult = useCallback(() => setLastSyncResult(null), []);

  return { isOnline, queueCount, syncing, syncQueue, queueMutation, lastSyncResult, dismissSyncResult, clearQueue: clearOfflineMutations };
}

// Offline-aware fetch wrapper: queues mutations when offline
export async function offlineFetch(
  url: string,
  init: RequestInit,
  queueFn: (url: string, method: string, body: unknown, desc: string) => Promise<void>,
  isOnline: boolean,
  description: string
): Promise<Response> {
  if (!isOnline) {
    await queueFn(url, init.method || "POST", JSON.parse(init.body as string), description);
    // Return a fake success response so mutations don't error
    return new Response(JSON.stringify({ queued: true, offline: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  return fetch(url, init);
}
