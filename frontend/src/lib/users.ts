import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { JiraUser, ProjectMember } from "../types";
import { API, CACHE_LIST, CACHE_STATIC } from "./api";
import { useDebounced } from "./hooks";

/** How many people a picker shows at once; typing narrows it server-side. */
export const USER_PICKER_LIMIT = 20;

export const ASSIGN_TO_ME_LABEL = "Assign to me";

/** The account Taskara acts as (shared cache with the comments' edit/delete gate). */
export function useMyself() {
  return useQuery({
    queryKey: ["myself"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/myself`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraUser>;
    },
    staleTime: CACHE_STATIC,
  }).data;
}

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
  const me = useMyself();
  const users = result.data ?? [];

  // Names of everyone seen so far, so a picked person keeps their label after the list changes.
  const names = useRef(new Map<string, string>());
  if (me) names.current.set(me.accountId, me.displayName);
  for (const u of users) names.current.set(u.accountId, u.displayName);

  // "Assign to me" leads the list until the user starts typing (then it's plain search results).
  const pinMe = !!me && !query.trim();
  const options = [
    ...(pinMe ? [{ value: me!.accountId, label: ASSIGN_TO_ME_LABEL }] : []),
    ...users.filter((u) => !pinMe || u.accountId !== me!.accountId).map((u) => ({ value: u.accountId, label: u.displayName })),
  ];

  return {
    users,
    options,
    labelFor: (accountId: string) => names.current.get(accountId),
    setQuery,
    loading: result.isFetching || q !== query.trim(),
  };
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
