import { dehydrate, hydrate } from "@tanstack/react-query";
import type { DehydratedState, Query, QueryClient } from "@tanstack/react-query";

// ─── Persisted query cache ──────────────────────────────────────────
// Light, frequently used lists survive a reload (IndexedDB), so opening the app shows them at
// once and refetches only what is stale (each query keeps its own staleTime). Issue details,
// comments, attachments and Confluence pages are never persisted.

const DB_NAME = "taskara-query-cache";
const STORE = "cache";
const ENTRY = "queries";

export const PERSIST_MAX_AGE = 24 * 60 * 60_000;

/** First element of the query keys worth keeping across reloads. */
export const PERSISTED_QUERY_KEYS = new Set([
  "projects",
  "project-recent",
  "priorities",
  "myself",
  "boards",
  "board-issues",
  "issues",
  "issue-types",
  "dashboard-recent-issues",
  "dashboard-sprints",
  "home-confluence",
  "notifications",
  "notifications-read",
]);

export interface SavedCache {
  buster: string;
  savedAt: number;
  state: DehydratedState;
}

/** Where the cache is kept; IndexedDB in the app, swappable in tests. */
export interface CacheStore {
  get(): Promise<SavedCache | undefined>;
  set(entry: SavedCache): Promise<unknown>;
  clear(): Promise<unknown>;
}

const BUSTER = __BUILD_ID__;

export function shouldPersistQuery(query: Query): boolean {
  return query.state.status === "success" && PERSISTED_QUERY_KEYS.has(String(query.queryKey[0]));
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB not available"));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export const indexedDbStore: CacheStore = {
  get: () => withStore<SavedCache | undefined>("readonly", (s) => s.get(ENTRY)),
  set: (entry) => withStore("readwrite", (s) => s.put(entry, ENTRY)),
  clear: () => withStore("readwrite", (s) => s.delete(ENTRY)),
};

/** Load the saved cache into `client`. Gives up after `timeoutMs` so a slow disk never blocks startup. */
export async function restoreQueryCache(client: QueryClient, store: CacheStore = indexedDbStore, timeoutMs = 500): Promise<boolean> {
  try {
    const saved = await Promise.race([
      store.get(),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), timeoutMs)),
    ]);
    if (!saved) return false;
    if (saved.buster !== BUSTER || Date.now() - saved.savedAt > PERSIST_MAX_AGE) {
      await store.clear().catch(() => {});
      return false;
    }
    hydrate(client, saved.state);
    return true;
  } catch {
    return false;
  }
}

/** Infinite lists (issues, notifications) keep only their first page: a stale restore refetches
 *  every stored page, and the rest loads again as you scroll. */
export function firstPagesOnly(state: DehydratedState): DehydratedState {
  return {
    ...state,
    queries: state.queries.map((q) => {
      const data = q.state.data as { pages?: unknown[]; pageParams?: unknown[] } | undefined;
      if (!data || !Array.isArray(data.pages) || data.pages.length <= 1) return q;
      return { ...q, state: { ...q.state, data: { pages: data.pages.slice(0, 1), pageParams: (data.pageParams ?? []).slice(0, 1) } } };
    }),
  };
}

/** Save the persistable part of the cache shortly after it changes, and when the page is hidden. */
export function persistQueryCache(client: QueryClient, store: CacheStore = indexedDbStore, delayMs = 1000): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    timer = undefined;
    const state = firstPagesOnly(dehydrate(client, { shouldDehydrateQuery: shouldPersistQuery }));
    const entry: SavedCache = { buster: BUSTER, savedAt: Date.now(), state };
    store.set(entry).catch(() => {}); // quota / private mode: just don't persist
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" && event.type !== "removed") return;
    if (!timer) timer = setTimeout(save, delayMs);
  });
  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      save();
    }
  };
  window.addEventListener("pagehide", flush);
  return () => {
    unsubscribe();
    if (timer) clearTimeout(timer);
    window.removeEventListener("pagehide", flush);
  };
}
