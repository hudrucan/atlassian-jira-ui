import { useEffect, useRef } from "react";
import type { View } from "../types";

/**
 * Minimal URL ↔ state sync so the browser Back/Forward buttons move between views,
 * projects and open issues instead of leaving the app.
 *
 * URL shape: `/<view>?project=KEY&issue=KEY-1&page=123` (page = Confluence page id). Opening an issue pushes an "overlay" entry;
 * closing it pops that entry, so Back after closing goes to the previous page, not the issue.
 */
export interface Route {
  view: View;
  project: string;
  issue: string | null;
  page: string | null;
}

const VIEWS: readonly View[] = ["dashboard", "list", "board", "sprint", "confluence", "about", "settings"];
const PAGE_ID = /^\d{1,20}$/;
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,19}$/;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$/;

/** Read whatever the URL specifies; fields absent from the URL are left out. */
export function parseRoute(loc: { pathname: string; search: string } = window.location): Partial<Route> {
  const out: Partial<Route> = {};
  const view = loc.pathname.replace(/^\/+|\/+$/g, "");
  if ((VIEWS as readonly string[]).includes(view)) out.view = view as View;
  const params = new URLSearchParams(loc.search);
  const project = params.get("project");
  if (project !== null && (project === "" || PROJECT_KEY.test(project))) out.project = project;
  const issue = params.get("issue");
  if (issue && ISSUE_KEY.test(issue)) out.issue = issue;
  const page = params.get("page");
  if (page && PAGE_ID.test(page)) out.page = page;
  return out;
}

export function routeUrl(route: Route): string {
  const params = new URLSearchParams();
  if (route.project) params.set("project", route.project);
  if (route.issue) params.set("issue", route.issue);
  if (route.page) params.set("page", route.page);
  const qs = params.toString();
  return `/${route.view}${qs ? `?${qs}` : ""}`;
}

const currentUrl = () => window.location.pathname + window.location.search;
const sameRoute = (a: Route, b: Route) =>
  a.view === b.view && a.project === b.project && a.issue === b.issue && a.page === b.page;

interface HistoryState {
  taskara: true;
  overlay?: boolean;
}

/**
 * Keep `route` mirrored in the URL and apply Back/Forward navigations through `apply`.
 * On load, a route in the URL (deep link / refresh) wins over the persisted state.
 */
export function useRouteSync(route: Route, apply: (route: Partial<Route>) => void) {
  const applyRef = useRef(apply);
  applyRef.current = apply;
  // undefined: not started; Partial<Route>: waiting for the URL route to be applied; null: syncing.
  const pending = useRef<Partial<Route> | null | undefined>(undefined);
  const prev = useRef<Route | null>(null);

  useEffect(() => {
    const onPop = () => {
      const r = parseRoute();
      const next: Route = { view: r.view ?? "dashboard", project: r.project ?? "", issue: r.issue ?? null, page: r.page ?? null };
      prev.current = next;
      applyRef.current(next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (pending.current === undefined) {
      pending.current = parseRoute();
      if (Object.keys(pending.current).length) applyRef.current(pending.current);
    }
    const target = pending.current;
    if (target) {
      // Wait until the state reflects the URL (idempotent under StrictMode's double effects).
      const applied = (Object.keys(target) as (keyof Route)[]).every((k) => route[k] === target[k]);
      if (!applied) return;
      pending.current = null;
      prev.current = route;
      window.history.replaceState({ taskara: true } satisfies HistoryState, "", routeUrl(route));
      return;
    }

    const before = prev.current;
    prev.current = route;
    const url = routeUrl(route);
    if (url === currentUrl() || (before && sameRoute(before, route))) return;

    const state = window.history.state as HistoryState | null;
    const closingOverlay = state?.overlay && before?.issue && !route.issue
      && before.view === route.view && before.project === route.project && before.page === route.page;
    if (closingOverlay) {
      window.history.back();
      return;
    }
    const openingOverlay = !!route.issue && !before?.issue
      && before?.view === route.view && before?.project === route.project && before?.page === route.page;
    window.history.pushState({ taskara: true, overlay: openingOverlay } satisfies HistoryState, "", url);
  }, [route.view, route.project, route.issue, route.page]);
}
