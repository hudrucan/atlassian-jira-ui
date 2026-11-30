import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { JiraUser, ProjectMember } from "../types";
import { API, CACHE_LIST } from "./api";
import { useDebounced } from "./hooks";

/** How many people a picker shows at once; typing narrows it server-side. */
export const USER_PICKER_LIMIT = 20;

/**
 * People assignable to issues in a project, searched on the server as the user types — a
 * fixed first page of "members" misses most of a big site. Keeps the last results while a new
 * search runs so the list doesn't flicker.
 */
export function useAssignableUsers(project: string | undefined) {
  const [query, setQuery] = useState("");
  const q = useDebounced(query.trim(), 250);
  const result = useQuery({
    queryKey: ["assignable", project, q],
    queryFn: async () => {
      const params = new URLSearchParams({ max_results: String(USER_PICKER_LIMIT) });
      if (q) params.set("query", q);
      const res = await fetch(`${API}/api/projects/${project}/members?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return ((await res.json()) as ProjectMember[]).filter((m) => m.active);
    },
    enabled: !!project,
    placeholderData: keepPreviousData,
    staleTime: CACHE_LIST,
  });
  return { users: result.data ?? [], setQuery, loading: result.isFetching || q !== query.trim() };
}

/** Any active user on the site (e.g. a project lead), searched on the server. */
export function useUserSearch(enabled = true) {
  const [query, setQuery] = useState("");
  const q = useDebounced(query.trim(), 250);
  const result = useQuery({
    queryKey: ["user-search", q],
    queryFn: async () => {
      const params = new URLSearchParams({ query: q, max_results: String(USER_PICKER_LIMIT) });
      const res = await fetch(`${API}/api/users/search?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraUser[]>;
    },
    enabled,
    placeholderData: keepPreviousData,
    staleTime: CACHE_LIST,
  });
  return { users: result.data ?? [], setQuery, loading: result.isFetching || q !== query.trim() };
}
