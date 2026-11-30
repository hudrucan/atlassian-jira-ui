import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { API, CACHE_STATIC } from "../../lib/api";

/* ── Project picker: recents + server-side search (instead of listing every project) ── */

export interface ProjectSummary { key: string; name: string; id: string; avatarUrl?: string }

export const RECENT_PROJECTS_KEY = "jira-ui-recent-projects";

export function readRecentProjectKeys(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_PROJECTS_KEY) || "[]");
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

export function rememberRecentProject(key: string) {
  try {
    const next = [key, ...readRecentProjectKeys().filter((k) => k !== key)].slice(0, 10);
    localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

/**
 * Recent projects (picked here first, then Jira's recently viewed) or, while typing, Jira's
 * server-side project search — debounced so each keystroke doesn't hit the API.
 */
export function useProjectPicker(allProjects: ProjectSummary[] | undefined, limit: number) {
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  const search = useQuery({
    queryKey: ["project-search", term],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects/search?query=${encodeURIComponent(term)}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ProjectSummary[]>;
    },
    enabled: !!term,
    staleTime: CACHE_STATIC,
  });

  const jiraRecent = useQuery({
    queryKey: ["project-recent"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects/recent`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ProjectSummary[]>;
    },
    staleTime: CACHE_STATIC,
  });

  const known = new Map<string, ProjectSummary>();
  for (const p of [...(jiraRecent.data ?? []), ...(allProjects ?? [])]) known.set(p.key, p);
  const recents: ProjectSummary[] = [];
  for (const key of [...readRecentProjectKeys(), ...(jiraRecent.data ?? []).map((p) => p.key)]) {
    const p = known.get(key);
    if (p && !recents.some((r) => r.key === key)) recents.push(p);
    if (recents.length >= limit) break;
  }

  const searching = !!term;
  return {
    query,
    setQuery,
    searching,
    pending: query.trim() !== term || (searching ? search.isLoading : jiraRecent.isLoading && !recents.length),
    items: searching ? (search.data ?? []) : recents,
  };
}

export function ProjectAvatar({ p, size }: { p: ProjectSummary; size: "sm" | "lg" }) {
  // Custom avatars need a Jira session cookie; show initials when the image can't load.
  const [broken, setBroken] = useState(false);
  const cls = size === "sm" ? "h-5 w-5 rounded text-[10px]" : "h-10 w-10 rounded-lg text-sm";
  return p.avatarUrl && !broken ? (
    <img src={p.avatarUrl} alt="" className={`${cls} shrink-0`} onError={() => setBroken(true)} />
  ) : (
    <span className={`${cls} flex shrink-0 items-center justify-center bg-zinc-700 font-bold text-zinc-200`}>{p.key.slice(0, 2)}</span>
  );
}

export function ProjectSearchInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Escape" && value) { e.stopPropagation(); onChange(""); } }}
      placeholder="Search projects…"
      aria-label="Search projects"
      className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-sm text-zinc-200 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
    />
  );
}
