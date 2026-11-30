import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { Icon } from "./components/ui/Icon";
import { Logo } from "./components/ui/Logo";
import type { IconName } from "./components/ui/Icon";
import { FILTER_SLOT_CLASS, SearchableSelect } from "./components/ui/SearchableSelect";
import { AboutPage } from "./features/about/AboutPage";
import { BoardView } from "./features/board/BoardView";
import { CreateIssueModal } from "./features/create/CreateIssueModal";
import { CreateProjectModal } from "./features/create/CreateProjectModal";
import { DashboardPage } from "./features/dashboard/DashboardPage";
import { FilterBar } from "./features/filters/FilterBar";
import { SavedFiltersDropdown, loadSavedFilters, persistSavedFilters } from "./features/filters/SavedFilters";
import { IssueDetailPanel } from "./features/issue/IssueDetailPanel";
import { Breadcrumbs } from "./features/layout/Breadcrumbs";
import { OfflineIndicator } from "./features/layout/OfflineIndicator";
import { ShortcutHelpOverlay } from "./features/layout/ShortcutHelpOverlay";
import { Sidebar } from "./features/layout/Sidebar";
import { BulkActionBar } from "./features/list/BulkActionBar";
import { ListView } from "./features/list/ListView";
import { NotificationBell } from "./features/notifications/NotificationBell";
import { rememberRecentProject } from "./features/projects/ProjectPicker";
import { CommandPalette } from "./features/search/CommandPalette";
import { SettingsPage } from "./features/settings/SettingsPage";
import { SprintDashboard } from "./features/sprint/SprintDashboard";
import { API, APP_VERSION, CACHE_STATIC } from "./lib/api";
import { isInputFocused, useTheme } from "./lib/hooks";
import { JiraHostContext } from "./lib/jira";
import { useOfflineQueue } from "./lib/offline";
import { isFilters, isString, usePersistentState } from "./lib/storage";
import { useRouteSync } from "./lib/router";
import { LinkRouterContext, type InternalTarget } from "./lib/links";
import { ConfluenceView } from "./features/confluence/ConfluenceView";
import type { Filters, Issue, SavedFilter, View } from "./types";

/** Header controls share one height so the row lines up (the ⌘K badge used to make Search taller). */
const HEADER_BTN = "flex h-[30px] shrink-0 items-center rounded-md transition-colors cursor-pointer";

export default function App() {
  const [theme, toggleTheme] = useTheme();

  const { isOnline, queueCount, syncing, syncQueue, queueMutation, lastSyncResult, dismissSyncResult } = useOfflineQueue();
  const [view, setView] = usePersistentState<View>("jira-ui-view", "list", (v) =>
    ["dashboard", "list", "board", "sprint", "confluence", "about", "settings"].includes(v as string));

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
  const [project, setProject] = usePersistentState("jira-ui-project", "", isString);
  // Feed the sidebar/home "Recent projects" lists.
  useEffect(() => {
    if (project) rememberRecentProject(project);
  }, [project]);
  const [filters, setFilters] = usePersistentState<Filters>("jira-ui-filters", { status: "", type: "", assignee: "" }, isFilters);
  const [issuesForFilters, setIssuesForFilters] = useState<Issue[]>([]);
  const [selectedIssueKey, setSelectedIssueKey] = useState<string | null>(null);
  // Comment to scroll to when an issue is opened from a notification (nonce re-triggers for the same id).
  const [focusComment, setFocusComment] = useState<{ id: string; nonce: number } | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCreateProjectModal, setShowCreateProjectModal] = useState(false);
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [selectedIssueIds, setSelectedIssueIds] = useState<Set<string>>(new Set());
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>(loadSavedFilters);
  const createMenuRef = useRef<HTMLDivElement>(null);

  // Open Confluence page (read-only view); lives in the URL like the open issue.
  const [confluencePage, setConfluencePage] = useState<string | null>(null);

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
  const handleCloseShortcutHelp = useCallback(() => setShowShortcutHelp(false), []);
  const handleCloseCreateModal = useCallback(() => setShowCreateModal(false), []);
  const handleCloseCreateProjectModal = useCallback(() => setShowCreateProjectModal(false), []);

  // Close create menu on outside click
  useEffect(() => {
    if (!showCreateMenu) return;
    const handler = (e: MouseEvent) => {
      if (createMenuRef.current && !createMenuRef.current.contains(e.target as Node)) {
        setShowCreateMenu(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showCreateMenu]);

  const hasActiveFilters = !!(project || filters.status || filters.type || filters.assignee);

  const handleSaveFilter = useCallback(() => {
    const name = prompt("Name for this filter:");
    if (!name?.trim()) return;
    const newFilter: SavedFilter = {
      id: Date.now().toString(),
      name: name.trim(),
      project,
      filters: { ...filters },
    };
    setSavedFilters((prev) => {
      const updated = [...prev, newFilter];
      persistSavedFilters(updated);
      return updated;
    });
  }, [project, filters]);

  const handleApplySavedFilter = useCallback((sf: SavedFilter) => {
    setProject(sf.project);
    setFilters(sf.filters);
  }, []);

  const handleRenameSavedFilter = useCallback((id: string, newName: string) => {
    setSavedFilters((prev) => {
      const updated = prev.map((sf) => (sf.id === id ? { ...sf, name: newName } : sf));
      persistSavedFilters(updated);
      return updated;
    });
  }, []);

  const handleDeleteSavedFilter = useCallback((id: string) => {
    setSavedFilters((prev) => {
      const updated = prev.filter((sf) => sf.id !== id);
      persistSavedFilters(updated);
      return updated;
    });
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+K / Cmd+K always works
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      // Skip single-key shortcuts when typing in inputs or when modals are open
      if (isInputFocused()) return;
      if (commandPaletteOpen) return;
      if (showShortcutHelp) return; // handled by ShortcutHelpOverlay itself
      if (showCreateModal) return;

      // Escape: close detail panel
      if (e.key === "Escape") {
        if (selectedIssueKey) {
          setSelectedIssueKey(null);
          e.preventDefault();
        }
        return;
      }

      // ? — show shortcut help
      if (e.key === "?") {
        e.preventDefault();
        setShowShortcutHelp(true);
        return;
      }

      // c — create new issue
      if (e.key === "c") {
        e.preventDefault();
        setShowCreateModal(true);
        return;
      }

      // b / l / d — switch views (only when detail panel is not open)
      if (!selectedIssueKey) {
        if (e.key === "b") {
          e.preventDefault();
          setView("board");
          return;
        }
        if (e.key === "i") {
          e.preventDefault();
          setView("list");
          return;
        }
        if (e.key === "s") {
          e.preventDefault();
          setView("sprint");
          return;
        }
        if (e.key === "d") {
          e.preventDefault();
          setView("dashboard");
          return;
        }
      }

      // j / k — navigate list view
      if (view === "list" && !selectedIssueKey) {
        const issueCount = issuesForFilters.length;
        if (e.key === "j") {
          e.preventDefault();
          setHighlightedIndex((prev) => Math.min(prev + 1, issueCount - 1));
          return;
        }
        if (e.key === "k") {
          e.preventDefault();
          setHighlightedIndex((prev) => Math.max(prev - 1, 0));
          return;
        }
        // Enter — open highlighted issue
        if (e.key === "Enter" && highlightedIndex >= 0 && highlightedIndex < issueCount) {
          e.preventDefault();
          setSelectedIssueKey(issuesForFilters[highlightedIndex].key);
          return;
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [commandPaletteOpen, showShortcutHelp, showCreateModal, selectedIssueKey, view, highlightedIndex, issuesForFilters]);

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
                <Logo className="h-6 w-6" /> <span className="text-zinc-300">Taskara</span>
              </button>
              <span className="ml-2 hidden text-xs font-normal text-zinc-600 xl:inline">v{APP_VERSION}</span>
              {!isOnline && (
                <span className="ml-2 inline-block h-2 w-2 rounded-full bg-amber-500" title="Offline" aria-label="Offline status indicator" />
              )}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="relative" ref={createMenuRef}>
              <button
                onClick={() => setShowCreateMenu(!showCreateMenu)}
                className={`${HEADER_BTN} gap-1 whitespace-nowrap bg-blue-600 px-2.5 text-xs font-medium text-white hover:bg-blue-500`}
                aria-label="Create"
                aria-haspopup="true"
                aria-expanded={showCreateMenu}
                title="Create (c)"
              >
                <span className="hidden sm:inline">+ Create</span>
                <span className="sm:hidden">+</span>
                <svg className="h-3 w-3 hidden sm:block" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 9l6 6 6-6" />
                </svg>
              </button>
              {showCreateMenu && (
                <div className="absolute right-0 mt-1 w-44 rounded-md border border-zinc-700 bg-zinc-900 shadow-lg z-50">
                  <button
                    onClick={() => { setShowCreateMenu(false); setShowCreateModal(true); }}
                    className="w-full px-3 py-2 text-left text-sm text-zinc-200 hover:bg-zinc-800 rounded-t-md flex items-center gap-2 cursor-pointer"
                    aria-label="Create issue"
                  >
                    <Icon name="file-text" className="h-4 w-4" /> Issue
                  </button>
                  <button
                    onClick={() => { setShowCreateMenu(false); setShowCreateProjectModal(true); }}
                    className="w-full px-3 py-2 text-left text-sm text-zinc-200 hover:bg-zinc-800 rounded-b-md flex items-center gap-2 cursor-pointer"
                    aria-label="Create project"
                  >
                    <Icon name="folder" className="h-4 w-4" /> Project
                  </button>
                </div>
              )}
            </div>
            <NotificationBell onOpen={openFromNotification} />
            <button
              onClick={() => setCommandPaletteOpen(true)}
              className={`${HEADER_BTN} gap-1.5 border border-zinc-700 bg-zinc-900 px-2.5 text-xs text-zinc-500 hover:border-zinc-600 hover:text-zinc-400`}
              aria-label="Open command palette"
              title="Search (Ctrl+K)"
            >
              <Icon name="search" className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden rounded border border-zinc-700 bg-zinc-800 px-1 text-[10px] leading-4 sm:inline">⌘K</kbd>
            </button>
            <button
              onClick={() => setShowShortcutHelp(true)}
              className={`${HEADER_BTN} hidden border border-zinc-700 bg-zinc-900 px-2.5 text-xs text-zinc-500 hover:border-zinc-600 hover:text-zinc-400 md:flex`}
              aria-label="Show shortcuts"
              title="Shortcuts (?)"
            >
              ?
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
                { id: "sprint" as View, label: "Sprint", icon: "sprint" as IconName },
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
          // One compact row on every width: selects share the space (labels truncate) below lg.
          <div className="mt-2 flex items-center gap-2">
            <SearchableSelect
              value={project}
              onChange={setProject}
              options={(projects || []).map((p) => ({ value: p.key, label: `${p.key} — ${p.name}` }))}
              placeholder="All Projects"
              className={FILTER_SLOT_CLASS}
            />
            <FilterBar filters={filters} onChange={setFilters} issues={issuesForFilters} />
            <SavedFiltersDropdown
              savedFilters={savedFilters}
              onApply={handleApplySavedFilter}
              onSave={handleSaveFilter}
              onRename={handleRenameSavedFilter}
              onDelete={handleDeleteSavedFilter}
              hasActiveFilters={hasActiveFilters}
            />
          </div>
        )}
      </header>

      {/* Breadcrumbs */}
      <Breadcrumbs view={view} project={project} projects={projects} selectedIssueKey={selectedIssueKey} onNavigate={setView} />

      {/* Sidebar + Main */}
      <div className="flex flex-1 overflow-hidden">
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          projects={projects}
          currentProject={project}
          onSelectProject={setProject}
          savedFilters={savedFilters}
          onApplySavedFilter={handleApplySavedFilter}
          view={view}
          onSetView={setView}
        />
        <main className="flex-1 overflow-auto">
          {view === "dashboard" && (
            <DashboardPage
              projects={projects}
              project={project}
              onSelectProject={setProject}
              onSetView={setView}
              onCreateIssue={() => setShowCreateModal(true)}
              onOpenSearch={() => setCommandPaletteOpen(true)}
              onSelectIssue={setSelectedIssueKey}
            />
          )}
          {view === "list" && <ListView project={project} filters={filters} onIssuesLoaded={setIssuesForFilters} onSelectIssue={setSelectedIssueKey} highlightedIndex={highlightedIndex} onHighlightChange={setHighlightedIndex} selectedIssueIds={selectedIssueIds} onSelectionChange={setSelectedIssueIds} />}
          {view === "board" && (
            <BoardView project={project} filters={filters} onIssuesLoaded={setIssuesForFilters} onSelectIssue={setSelectedIssueKey} isOnline={isOnline} queueMutation={queueMutation} />
          )}
          {view === "sprint" && <SprintDashboard project={project} onSelectIssue={setSelectedIssueKey} />}
          {view === "confluence" && <ConfluenceView pageId={confluencePage} onOpenPage={setConfluencePage} />}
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

      {/* Shortcut Help Overlay */}
      {showShortcutHelp && <ShortcutHelpOverlay onClose={handleCloseShortcutHelp} />}

      {/* Create Issue Modal */}
      {showCreateModal && <CreateIssueModal onClose={handleCloseCreateModal} defaultProject={project} isOnline={isOnline} queueMutation={queueMutation} />}
      {showCreateProjectModal && <CreateProjectModal onClose={handleCloseCreateProjectModal} />}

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
    </JiraHostContext.Provider>
  );
}
