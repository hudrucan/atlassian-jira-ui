import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { Icon } from "./components/ui/Icon";
import { Logo } from "./components/ui/Logo";
import type { IconName } from "./components/ui/Icon";
import { FILTER_SLOT_CLASS, SearchableSelect } from "./components/ui/SearchableSelect";
import { AboutPage } from "./features/about/AboutPage";
import { BoardView } from "./features/board/BoardView";
import { CreateIssueModal } from "./features/create/CreateIssueModal";
import { DashboardPage } from "./features/dashboard/DashboardPage";
import { FilterBar } from "./features/filters/FilterBar";
import { IssueDetailPanel } from "./features/issue/IssueDetailPanel";
import { Breadcrumbs } from "./features/layout/Breadcrumbs";
import { OfflineIndicator } from "./features/layout/OfflineIndicator";
import { Sidebar } from "./features/layout/Sidebar";
import { BulkActionBar } from "./features/list/BulkActionBar";
import { ListView } from "./features/list/ListView";
import { NotificationBell } from "./features/notifications/NotificationBell";
import { rememberRecentProject } from "./features/projects/ProjectPicker";
import { CommandPalette } from "./features/search/CommandPalette";
import { SettingsPage } from "./features/settings/SettingsPage";
import { API, APP_VERSION, CACHE_STATIC } from "./lib/api";
import { useTheme } from "./lib/hooks";
import { JiraHostContext } from "./lib/jira";
import { useMyself } from "./lib/users";
import { MyAccountContext } from "./components/editor/AdfRenderer";
import { useOfflineQueue } from "./lib/offline";
import { PULL_THRESHOLD, usePullToRefresh, useRefreshAll } from "./lib/refresh";
import { PullIndicator, TopProgress } from "./components/ui/Progress";
import { isFilters, isString, usePersistentState } from "./lib/storage";
import { parseRoute, useRouteSync } from "./lib/router";
import { LinkRouterContext, type InternalTarget } from "./lib/links";
import { ConfluenceView } from "./features/confluence/ConfluenceView";
import type { Filters, Issue, View } from "./types";

/** Header controls share one height so the row lines up. */
const HEADER_BTN = "flex h-[30px] shrink-0 items-center rounded-md transition-colors cursor-pointer";

/** `?comment=123` from a push tapped while Taskara was closed (see public/push-sw.js). */
function urlComment(): string | null {
  const id = new URLSearchParams(window.location.search).get("comment");
  return id && /^[\w-]{1,40}$/.test(id) ? id : null;
}

export default function App() {
  const [theme, toggleTheme] = useTheme();

  const { isOnline, queueCount, syncing, syncQueue, queueMutation, lastSyncResult, dismissSyncResult } = useOfflineQueue();
  // Start from the URL, so the first render already fetches what it names (not the last session's).
  const [urlRoute] = useState(() => parseRoute());
  const [view, setView] = usePersistentState<View>("jira-ui-view", "list", (v) =>
    ["dashboard", "list", "board", "confluence", "about", "settings"].includes(v as string), urlRoute.view);

  // Listen for navigate-settings events from ErrorDisplay
  useEffect(() => {
    const handler = () => setView("settings");
    window.addEventListener("navigate-settings", handler);
    return () => window.removeEventListener("navigate-settings", handler);
  }, []);

  // Listen for navigate-view events (e.g. the board's ">100 issues" banner → list view)
  useEffect(() => {
    const handler = (e: Event) => setView((e as CustomEvent).detail as View);
    window.addEventListener("navigate-view", handler);
    return () => window.removeEventListener("navigate-view", handler);
  }, []);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [project, setProject] = usePersistentState("jira-ui-project", "", isString, urlRoute.project);
  // Feed the sidebar/home "Recent projects" lists.
  useEffect(() => {
    if (project) rememberRecentProject(project);
  }, [project]);
  const [filters, setFilters] = usePersistentState<Filters>("jira-ui-filters", { status: "", type: "", assignee: "" }, isFilters);
  const [issuesForFilters, setIssuesForFilters] = useState<Issue[]>([]);
  const [selectedIssueKey, setSelectedIssueKey] = useState<string | null>(urlRoute.issue ?? null);
  // Comment to scroll to when an issue is opened from a notification (nonce re-triggers for the same id).
  // Opened cold from a push (`?issue=KEY-1&comment=123`, see public/push-sw.js): start focused on it.
  const [focusComment, setFocusComment] = useState<{ id: string; nonce: number } | null>(() => {
    const id = urlComment();
    return urlRoute.issue && id ? { id, nonce: Date.now() } : null;
  });
  // The same for a Confluence page's comment; tied to its page so it never leaks into another one.
  const [focusPageComment, setFocusPageComment] = useState<{ pageId: string; id: string; nonce: number } | null>(() => {
    const id = urlComment();
    return !urlRoute.issue && urlRoute.page && id ? { pageId: urlRoute.page, id, nonce: Date.now() } : null;
  });
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedIssueIds, setSelectedIssueIds] = useState<Set<string>>(new Set());
  const { refresh, refreshing } = useRefreshAll();
  const [mainEl, setMainEl] = useState<HTMLElement | null>(null);
  // Manual refresh (↻ or pull): a top progress bar while it runs, a brief "Updated" after.
  const [updatedAt, setUpdatedAt] = useState(0);
  const manualRefresh = useCallback(() => refresh().then(() => setUpdatedAt(Date.now())), [refresh]);
  useEffect(() => {
    if (!updatedAt) return;
    const t = setTimeout(() => setUpdatedAt(0), 1500);
    return () => clearTimeout(t);
  }, [updatedAt]);
  const pull = usePullToRefresh(mainEl, manualRefresh);

  // Open Confluence page (read-only view); lives in the URL like the open issue.
  const [confluencePage, setConfluencePage] = useState<string | null>(urlRoute.page ?? null);

  // Browser Back/Forward: mirror view, project, open issue and Confluence page in the URL.
  useRouteSync({ view, project, issue: selectedIssueKey, page: confluencePage }, (r) => {
    if (r.view !== undefined) setView(r.view);
    if (r.project !== undefined) setProject(r.project);
    if (r.issue !== undefined) setSelectedIssueKey(r.issue);
    if (r.page !== undefined) setConfluencePage(r.page);
  });

  // Links to this site's issues / Confluence pages (descriptions, comments, pages) open in-app.
  const openInternal = useCallback((target: InternalTarget) => {
    if (target.kind === "issue") {
      setSelectedIssueKey(target.key);
    } else {
      setSelectedIssueKey(null);
      setView("confluence");
      setConfluencePage(target.id);
    }
  }, []);

  const handleCloseDetail = useCallback(() => { setSelectedIssueKey(null); setFocusComment(null); }, []);
  const openFromNotification = useCallback((key: string, commentId?: string) => {
    setSelectedIssueKey(key);
    setFocusComment(commentId ? { id: commentId, nonce: Date.now() } : null);
  }, []);
  const openPageFromNotification = useCallback((pageId: string, commentId?: string) => {
    setSelectedIssueKey(null);
    setFocusPageComment(commentId ? { pageId, id: commentId, nonce: Date.now() } : null);
    setView("confluence");
    setConfluencePage(pageId);
  }, [setView]);

  // A push notification was clicked while Taskara was open (see public/push-sw.js).
  useEffect(() => {
    const sw = "serviceWorker" in navigator ? navigator.serviceWorker : undefined;
    if (!sw) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== "taskara-open-notification") return;
      if (typeof e.data.pageId === "string") openPageFromNotification(e.data.pageId, e.data.commentId);
      else if (typeof e.data.key === "string") openFromNotification(e.data.key, e.data.commentId);
    };
    sw.addEventListener("message", onMessage);
    return () => sw.removeEventListener("message", onMessage);
  }, [openFromNotification, openPageFromNotification]);
  const handleCloseCreateModal = useCallback(() => setShowCreateModal(false), []);

  // Jira connection (host for "open in Jira" links; whether the API token is configured)
  // A failed request means the backend isn't up (yet) — not that Jira is unconfigured.
  const { data: jiraSettings, isError: serverDown, refetch: retryServer, isFetching: checkingServer } = useQuery({
    queryKey: ["settings-host"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/settings`);
      if (!res.ok) throw new Error(`Server responded ${res.status}`);
      return res.json() as Promise<{ jira_host: string; configured: boolean }>;
    },
    staleTime: CACHE_STATIC,
    retry: false,
    refetchInterval: (query) => (query.state.status === "error" ? 3000 : false),
  });
  const jiraHost = jiraSettings?.jira_host?.replace(/\/$/, "") || "";
  // Mentions of me stand out in issue and Confluence text (shared, cached "myself" query).
  const me = useMyself();
  const configured = !!jiraSettings?.configured;
  const needsSetup = jiraSettings !== undefined && !configured;

  const { data: projects } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<
        { key: string; name: string; id: string; avatarUrl?: string }[]
      >;
    },
    staleTime: CACHE_STATIC,
    enabled: configured,
  });

  if (serverDown && !jiraSettings) {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-zinc-950 px-4 text-center" data-testid="server-down">
        <Logo className="mb-4 h-14 w-14" />
        <h1 className="mb-1 text-2xl font-bold text-zinc-100">Waiting for the Taskara server…</h1>
        <p className="mb-4 max-w-md text-sm text-zinc-400">
          The backend isn't responding yet (it starts at login). Retrying every few seconds.
          If it stays down, restart it and check <code className="rounded bg-zinc-800 px-1">~/Library/Logs/taskara.log</code>:
        </p>
        <pre className="mb-6 max-w-full overflow-x-auto rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-left text-xs text-zinc-300">launchctl kickstart -k gui/$(id -u)/local.taskara</pre>
        <button
          onClick={() => retryServer()}
          disabled={checkingServer}
          className="rounded-md border border-zinc-700 px-5 py-2.5 text-sm text-zinc-300 hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
        >
          {checkingServer ? "Checking…" : "Retry now"}
        </button>
      </div>
    );
  }

  // No API token yet: Settings is the only useful page.
  if (needsSetup && view !== "settings") {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-zinc-950 px-4 text-center">
        <Logo className="mb-4 h-14 w-14" />
        <h1 className="mb-1 text-2xl font-bold text-zinc-100">Taskara</h1>
        <p className="mb-6 max-w-md text-sm text-zinc-400">
          Connect to Jira: set your site, email and API token in Settings (stored in <code>backend/.env</code>).
        </p>
        <button
          onClick={() => setView("settings")}
          className="flex items-center gap-2 rounded-md bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-500 cursor-pointer"
        >
          <Icon name="settings" /> Open Settings
        </button>
        <footer className="absolute bottom-4 text-xs text-zinc-600">v{APP_VERSION}</footer>
      </div>
    );
  }

  if (needsSetup && view === "settings") {
    return (
      <div className="flex h-screen flex-col bg-zinc-950">
        <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-3 sm:px-6">
          <h1 className="flex items-center gap-2 text-lg font-bold text-zinc-100"><Logo className="h-6 w-6" /> Taskara — Settings</h1>
        </header>
        <main className="flex-1 overflow-auto">
          <SettingsPage />
        </main>
      </div>
    );
  }

  return (
    <JiraHostContext.Provider value={jiraHost}>
    <MyAccountContext.Provider value={me?.accountId ?? null}>
    <LinkRouterContext.Provider value={openInternal}>
    <div className="flex h-screen flex-col">
      {/* Offline indicator banner */}
      <OfflineIndicator
        isOnline={isOnline}
        queueCount={queueCount}
        syncing={syncing}
        lastSyncResult={lastSyncResult}
        onSync={syncQueue}
        onDismiss={dismissSyncResult}
      />

      {/* Header */}
      <header className="border-b border-zinc-800 px-4 sm:px-6 py-3">
        {/* Wraps instead of overflowing: below lg the view switcher drops to its own full-width row. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto flex min-w-0 items-center gap-2">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className={`${HEADER_BTN} border border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-400 hover:border-zinc-600 hover:text-zinc-200`}
              aria-label="Toggle sidebar"
            >
              <Icon name="menu" className="h-4 w-4" />
            </button>
            <h1 className="flex items-center whitespace-nowrap text-lg font-bold">
              <button onClick={() => setView("dashboard")} className="flex items-center gap-2 hover:opacity-80 transition-opacity cursor-pointer" title="Go to Dashboard">
                <Logo className="h-6 w-6" /> <span className="text-zinc-300 max-[339px]:hidden">Taskara</span>
              </button>
              <span className="ml-2 hidden text-xs font-normal text-zinc-600 xl:inline">v{APP_VERSION}</span>
              {!isOnline && (
                <span className="ml-2 inline-block h-2 w-2 rounded-full bg-amber-500" title="Offline" aria-label="Offline status indicator" />
              )}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={() => manualRefresh()}
              disabled={refreshing}
              className={`${HEADER_BTN} border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-500 hover:border-zinc-600 hover:text-zinc-400 disabled:cursor-default`}
              aria-label="Refresh"
              title="Refresh"
              data-testid="refresh-button"
            >
              <Icon name="refresh" className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
            <NotificationBell onOpen={openFromNotification} onOpenPage={openPageFromNotification} />
            <button
              onClick={() => setCommandPaletteOpen(true)}
              className={`${HEADER_BTN} gap-1.5 border border-zinc-700 bg-zinc-900 px-2.5 text-xs text-zinc-500 hover:border-zinc-600 hover:text-zinc-400`}
              aria-label="Open command palette"
              title="Search"
            >
              <Icon name="search" className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
            </button>
            <button
              onClick={toggleTheme}
              className={`${HEADER_BTN} border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-500 hover:border-zinc-600 hover:text-zinc-400`}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} className="h-4 w-4" />
            </button>
          </div>
            {/* Below lg the sidebar (☰) switches views; the tabs would eat vertical space */}
            <nav className="hidden h-[30px] items-center rounded-md border border-zinc-700 bg-zinc-900 p-0.5 lg:flex" role="tablist" aria-label="View switcher">
              {([
                { id: "dashboard" as View, label: "Home", icon: "home" as IconName },
                { id: "list" as View, label: "List", icon: "list" as IconName },
                { id: "board" as View, label: "Board", icon: "board" as IconName },
                { id: "confluence" as View, label: "Confluence", icon: "file-text" as IconName },
              ]).map((v) => (
                <button
                  key={v.id}
                  role="tab"
                  aria-selected={view === v.id}
                  onClick={() => setView(v.id)}
                  className={`flex h-6 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded px-2.5 text-xs font-medium transition-colors lg:flex-none ${
                    view === v.id
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                  }`}
                >
                  <Icon name={v.icon} className="h-3.5 w-3.5 shrink-0" />
                  {v.label}
                </button>
              ))}
            </nav>
        </div>
        {view !== "dashboard" && view !== "about" && view !== "settings" && view !== "confluence" && (
          // One compact row on every width: each select is as wide as its label (long ones truncate).
          <div className="mt-2 flex items-center gap-2">
            <SearchableSelect
              value={project}
              onChange={setProject}
              options={(projects || []).map((p) => ({ value: p.key, label: `${p.key} — ${p.name}` }))}
              placeholder="All Projects"
              className={FILTER_SLOT_CLASS}
              fit
            />
            <FilterBar filters={filters} onChange={setFilters} issues={issuesForFilters} />
          </div>
        )}
      </header>

      {/* Breadcrumbs */}
      <Breadcrumbs
        view={view}
        project={project}
        projects={projects}
        selectedIssueKey={selectedIssueKey}
        confluencePageId={confluencePage}
        onNavigate={setView}
        onConfluenceHome={() => setConfluencePage(null)}
      />

      {/* Sidebar + Main */}
      <div className="relative flex flex-1 overflow-hidden">
        <TopProgress active={refreshing} />
        {updatedAt > 0 && (
          <div
            className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-300 shadow-lg"
            role="status"
            data-testid="refresh-toast"
          >
            Updated
          </div>
        )}
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          projects={projects}
          currentProject={project}
          onSelectProject={setProject}
          view={view}
          onSetView={setView}
          onCreateIssue={() => setShowCreateModal(true)}
        />
        <main ref={setMainEl} className="relative flex-1 overflow-auto overscroll-y-contain">
          {/* Only while pulling; once released, the top progress bar shows the refresh. */}
          {pull > 0 && (
            <div
              className="pointer-events-none absolute left-1/2 top-0 z-30"
              style={{
                transform: `translate(-50%, ${Math.min(pull, PULL_THRESHOLD * 1.2) - 32}px)`,
                opacity: Math.min(1, pull / (PULL_THRESHOLD * 0.6)),
              }}
              data-testid="pull-indicator"
              aria-hidden="true"
            >
              <PullIndicator progress={pull / PULL_THRESHOLD} />
            </div>
          )}
          {view === "dashboard" && (
            <DashboardPage onSetView={setView} onSelectIssue={setSelectedIssueKey} onOpenPage={openPageFromNotification} />
          )}
          {view === "list" && <ListView project={project} filters={filters} onIssuesLoaded={setIssuesForFilters} onSelectIssue={setSelectedIssueKey} selectedIssueIds={selectedIssueIds} onSelectionChange={setSelectedIssueIds} />}
          {view === "board" && (
            <BoardView project={project} filters={filters} onIssuesLoaded={setIssuesForFilters} onSelectIssue={setSelectedIssueKey} isOnline={isOnline} queueMutation={queueMutation} />
          )}
          {view === "confluence" && <ConfluenceView pageId={confluencePage} onOpenPage={setConfluencePage} focusComment={focusPageComment?.pageId === confluencePage ? focusPageComment : null} />}
          {view === "about" && <AboutPage />}
          {view === "settings" && <SettingsPage />}
        </main>
      </div>

      {/* Issue Detail Panel */}
      {selectedIssueKey && (
        <IssueDetailPanel
          key={selectedIssueKey}
          issueKey={selectedIssueKey}
          onClose={handleCloseDetail}
          // Parent/linked issues can live in other projects; only reuse the filter's project when it matches.
          projectKey={project && selectedIssueKey.startsWith(`${project}-`) ? project : undefined}
          isOnline={isOnline}
          queueMutation={queueMutation}
          onOpenIssue={setSelectedIssueKey}
          focusComment={focusComment}
        />
      )}

      {/* Command Palette */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onSelectIssue={(key) => setSelectedIssueKey(key)}
        project={project}
      />


      {/* Create Issue Modal */}
      {showCreateModal && <CreateIssueModal onClose={handleCloseCreateModal} defaultProject={project} isOnline={isOnline} queueMutation={queueMutation} />}

      {/* Bulk Action Bar */}
      {view === "list" && selectedIssueIds.size > 0 && (
        <BulkActionBar
          selectedIds={selectedIssueIds}
          onDeselect={() => setSelectedIssueIds(new Set())}
          project={project}
        />
      )}
    </div>
    </LinkRouterContext.Provider>
    </MyAccountContext.Provider>
    </JiraHostContext.Provider>
  );
}
