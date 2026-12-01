import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PERSIST_MAX_AGE, persistQueryCache, restoreQueryCache } from "./queryCache";
import type { CacheStore, SavedCache } from "./queryCache";

function memoryStore(initial?: SavedCache) {
  let entry = initial;
  const store: CacheStore & { entry: () => SavedCache | undefined } = {
    get: async () => entry,
    set: async (e) => { entry = e; },
    clear: async () => { entry = undefined; },
    entry: () => entry,
  };
  return store;
}

afterEach(() => vi.useRealTimers());

describe("Feature: Persisted query cache", () => {
  describe("Scenario: Light lists are saved, details are not", () => {
    it("Given projects and an issue detail in the cache, then only the projects are saved", async () => {
      vi.useFakeTimers();
      const client = new QueryClient();
      const store = memoryStore();
      const stop = persistQueryCache(client, store, 10);
      client.setQueryData(["projects"], [{ key: "PROJ" }]);
      client.setQueryData(["issue", "PROJ-1"], { key: "PROJ-1", description: "secret" });
      await vi.advanceTimersByTimeAsync(20);
      stop();

      const keys = store.entry()!.state.queries.map((q) => q.queryKey[0]);
      expect(keys).toEqual(["projects"]);
      expect(store.entry()!.buster).toBe("test");
    });
  });

  describe("Scenario: Long lists are saved with their first page only", () => {
    it("Given three loaded pages of issues, then only the first page is saved", async () => {
      vi.useFakeTimers();
      const client = new QueryClient();
      const store = memoryStore();
      const stop = persistQueryCache(client, store, 10);
      client.setQueryData(["issues", "PROJ", "list"], { pages: [{ issues: [1] }, { issues: [2] }, { issues: [3] }], pageParams: ["", "t2", "t3"] });
      await vi.advanceTimersByTimeAsync(20);
      stop();

      expect(store.entry()!.state.queries[0].state.data).toEqual({ pages: [{ issues: [1] }], pageParams: [""] });
    });
  });

  describe("Scenario: Restoring keeps each query's age", () => {
    it("Given a saved cache, then it is restored with its original update time", async () => {
      const source = new QueryClient();
      source.setQueryData(["projects"], [{ key: "PROJ" }], { updatedAt: 1_000 });
      const store = memoryStore();
      const stop = persistQueryCache(source, store, 0);
      source.setQueryData(["priorities"], [{ name: "High" }]);
      await new Promise((r) => setTimeout(r, 5));
      stop();

      const target = new QueryClient();
      expect(await restoreQueryCache(target, store)).toBe(true);
      expect(target.getQueryData(["projects"])).toEqual([{ key: "PROJ" }]);
      // Old data stays old, so it refetches on mount instead of being treated as fresh.
      expect(target.getQueryState(["projects"])!.dataUpdatedAt).toBe(1_000);
    });
  });

  describe("Scenario: Outdated caches are dropped", () => {
    const state = { mutations: [], queries: [] };

    it("Given a cache from another build, then it is cleared and not restored", async () => {
      const store = memoryStore({ buster: "older-build", savedAt: Date.now(), state });
      expect(await restoreQueryCache(new QueryClient(), store)).toBe(false);
      expect(store.entry()).toBeUndefined();
    });

    it("Given a cache older than a day, then it is cleared and not restored", async () => {
      const store = memoryStore({ buster: "test", savedAt: Date.now() - PERSIST_MAX_AGE - 1, state });
      expect(await restoreQueryCache(new QueryClient(), store)).toBe(false);
      expect(store.entry()).toBeUndefined();
    });

    it("Given storage that fails, then startup continues without a cache", async () => {
      const store: CacheStore = { get: () => Promise.reject(new Error("blocked")), set: async () => {}, clear: async () => {} };
      expect(await restoreQueryCache(new QueryClient(), store)).toBe(false);
    });
  });
});
