import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { UserMenu } from "./features/layout/UserMenu";
import { BulkActionBar } from "./features/list/BulkActionBar";
import { ListView } from "./features/list/ListView";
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
import type { Filters, Issue, SavedFilter, View } from "./types";

export default function App() {
  const appQueryClient = useQueryClient();
  const [theme, toggleTheme] = useTheme();

  // OAuth auth state
  const { data: authData, refetch: refetchAuth } = useQuery({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const res = await fetch(`${API}/auth/me`);
      if (!res.ok) return { authenticated: false };
      return res.json() as Promise<{ authenticated: boolean; user?: { accountId: string; displayName: string; avatarUrl: string; emailAddress: string }; cloud_id?: string; resources?: { id: string; name: string; url: string; avatarUrl?: string }[] }>;
    },
    staleTime: CACHE_STATIC,
  });
  const isAuthenticated = authData?.authenticated || false;
  const authUser = authData?.user;
  const { isOnline, queueCount, syncing, syncQueue, queueMutation, lastSyncResult, dismissSyncResult } = useOfflineQueue();
  const [view, setView] = usePersistentState<View>("jira-ui-view", "list", (v) =>
    ["dashboard", "list", "board", "sprint", "about", "settings"].includes(v as string));
  const [authError, setAuthError] = useState("");
  const [siteConfirmed, setSiteConfirmed] = useState(false);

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

  // Check for OAuth error or failed callback in URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get("auth_error");
    const detail = params.get("detail");
    const code = params.get("code");
    const state = params.get("state");

    if (err) {
      // Explicit error from backend
      setAuthError(`${err.replace(/_/g, " ")}${detail ? `: ${detail}` : ""}`);
      window.history.replaceState({}, "", window.location.pathname);
    } else if (code && state && window.location.pathname === "/") {
      // OAuth callback landed on frontend instead of backend — routing issue!
      // This means /auth/callback isn't proxied to the backend
      setAuthError("OAuth callback failed — the server did not process the login. This usually means /auth/ routes are not configured in the reverse proxy (nginx/Traefik). Contact your administrator.");
      window.history.replaceState({}, "", window.location.pathname);
    }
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
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCreateProjectModal, setShowCreateProjectModal] = useState(false);
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [selectedIssueIds, setSelectedIssueIds] = useState<Set<string>>(new Set());
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>(loadSavedFilters);
  const createMenuRef = useRef<HTMLDivElement>(null);

  // Browser Back/Forward: mirror view, project and open issue in the URL.
  useRouteSync({ view, project, issue: selectedIssueKey }, (r) => {
    if (r.view !== undefined) setView(r.view);
    if (r.project !== undefined) setProject(r.project);
    if (r.issue !== undefined) setSelectedIssueKey(r.issue);
  });

  const handleCloseDetail = useCallback(() => setSelectedIssueKey(null), []);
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

  // Fetch settings (includes auth config + jira host)
  const { data: jiraSettings, isLoading: settingsLoading } = useQuery({
    queryKey: ["settings-host"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/settings`);
      if (!res.ok) return { jira_host: "", auth_api_token_enabled: false, auth_oauth_enabled: false, oauth_configured: false, app_env: "development" };
      return res.json() as Promise<{ jira_host: string; auth_api_token_enabled: boolean; auth_oauth_enabled: boolean; oauth_configured?: boolean; app_env: string }>;
    },
    staleTime: CACHE_STATIC,
  });
  const jiraHost = jiraSettings?.jira_host?.replace(/\/$/, "") || "";

  // Determine if we have a working auth method
  // API Token mode doesn't need auth/me to resolve — it works immediately
  const settingsReady = !settingsLoading && jiraSettings !== undefined;
  const apiTokenWorks = settingsReady && jiraSettings?.auth_api_token_enabled;
  const oauthWorks = settingsReady && jiraSettings?.auth_oauth_enabled && isAuthenticated;
  const authReady = apiTokenWorks || oauthWorks;
  const needsLogin = settingsReady && !authReady;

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
    enabled: authReady,
  });

  // If auth check is done and no working method, show login screen
  if (needsLogin && view !== "settings") {
    return (
      <JiraHostContext.Provider value={jiraHost}>
      <div className="flex h-screen flex-col items-center justify-center bg-zinc-950 text-center px-4">
        <span className="text-5xl mb-3">⚡</span>
        <h1 className="text-3xl font-bold text-zinc-100 mb-1">Taskara</h1>
        <p className="text-sm text-zinc-500 mb-4">A faster, modern UI for Jira Cloud</p>
        <p className="text-zinc-400 max-w-lg mb-4 text-sm leading-relaxed">
          {jiraSettings?.auth_oauth_enabled
            ? "Log in with your Atlassian account. Your Jira, your browser — we just make it faster."
            : "Configure authentication in Settings to connect to Jira."}
        </p>

        {/* Auth error banner on login page */}
        {authError && (
          <div className="max-w-xl w-full rounded-lg border border-red-800 bg-red-950/50 px-4 py-3 mb-6 text-left">
            <div className="flex items-start gap-2">
              <span className="text-red-400 shrink-0">⚠️</span>
              <div>
                <div className="text-sm font-medium text-red-300">Login failed</div>
                <div className="text-xs text-red-400/80 mt-1">{authError}</div>
              </div>
              <button onClick={() => setAuthError("")} className="ml-auto text-red-400 hover:text-red-200 cursor-pointer bg-transparent border-none p-0 text-sm shrink-0">✕</button>
            </div>
          </div>
        )}

        {/* Trust signals */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl mb-8 text-left">
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2.5">
            <div className="text-sm font-medium text-zinc-200">🔒 No data stored</div>
            <div className="text-xs text-zinc-500 mt-0.5">Your Jira content stays in your browser. We never store issues, comments, or attachments on our servers.</div>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2.5">
            <div className="text-sm font-medium text-zinc-200">🛡️ Encrypted &amp; private</div>
            <div className="text-xs text-zinc-500 mt-0.5">OAuth tokens encrypted at rest. Session fingerprinting prevents unauthorized access. GDPR compliant.</div>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2.5">
            <div className="text-sm font-medium text-zinc-200">⚡ Your Jira, faster</div>
            <div className="text-xs text-zinc-500 mt-0.5">Keyboard-driven. Ctrl+K search. Kanban drag &amp; drop. Sprint charts. Dark mode. Works offline.</div>
          </div>
        </div>

        <div className="flex gap-3 mb-6">
          {jiraSettings?.auth_oauth_enabled && (
            <a
              href={`${API}/auth/login`}
              className="rounded-md bg-blue-600 px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 no-underline"
            >
              Login with Atlassian
            </a>
          )}
          <button
            onClick={() => setView("settings")}
            className="rounded-md border border-zinc-700 px-5 py-2.5 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer"
          >
            ⚙ Settings
          </button>
        </div>

        <p className="text-xs text-zinc-600 max-w-md">
          Not affiliated with Atlassian. Open source (<a href="https://github.com/ALT-F1-OpenClaw/atlassian-jira-ui" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">GitHub</a>). Built by <a href="https://www.alt-f1.be" target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline">ALT-F1 SRL</a>, Brussels 🇧🇪
        </p>
        <footer className="absolute bottom-4 text-xs text-zinc-600">v{APP_VERSION}</footer>
      </div>
      </JiraHostContext.Provider>
    );
  }

  // Site picker: show after OAuth login when user has multiple Jira sites and hasn't confirmed selection
  const oauthResources = authData?.resources || [];
  const needsSiteSelection = oauthWorks && oauthResources.length > 1 && !siteConfirmed
    && !localStorage.getItem(`jira-ui-site-confirmed-${authData?.user?.accountId}`);

  if (needsSiteSelection && view !== "settings") {
    return (
      <JiraHostContext.Provider value={jiraHost}>
      <div className="flex h-screen flex-col items-center justify-center bg-zinc-950 text-center px-4">
        <span className="text-6xl mb-4">🌐</span>
        <h1 className="text-2xl font-bold text-zinc-100 mb-2">Choose your Jira site</h1>
        <p className="text-zinc-400 max-w-md mb-6">
          You have access to {oauthResources.length} Jira sites. Select the one you'd like to work with.
          You can switch sites later from the user menu.
        </p>
        <div className="w-full max-w-md space-y-2">
          {oauthResources.map((site) => (
            <button
              key={site.id}
              onClick={async () => {
                if (site.id !== authData?.cloud_id) {
                  await fetch(`${API}/auth/select-site`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ cloud_id: site.id }),
                  });
                  refetchAuth();
                  appQueryClient.invalidateQueries();
                }
                localStorage.setItem(`jira-ui-site-confirmed-${authData?.user?.accountId}`, "1");
                setSiteConfirmed(true);
              }}
              className={`w-full flex items-center gap-4 rounded-lg border px-4 py-3 text-left transition-colors cursor-pointer ${
                site.id === authData?.cloud_id
                  ? "border-blue-500 bg-blue-950/30 text-zinc-100"
                  : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:bg-zinc-800"
              }`}
              data-testid={`site-option-${site.id}`}
            >
              {site.avatarUrl ? (
                <img src={site.avatarUrl} alt="" className="h-8 w-8 rounded" />
              ) : (
                <div className="h-8 w-8 rounded bg-blue-600 flex items-center justify-center text-sm font-bold text-white">
                  {site.name.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-sm">{site.name}</div>
                <div className="text-xs text-zinc-500 truncate">{site.url}</div>
              </div>
              {site.id === authData?.cloud_id && (
                <span className="text-blue-400 text-sm">✓ Current</span>
              )}
            </button>
          ))}
        </div>
        <footer className="absolute bottom-4 text-xs text-zinc-600">v{APP_VERSION}</footer>
      </div>
      </JiraHostContext.Provider>
    );
  }

  // Settings page is always accessible (even without auth)
  if (needsLogin && view === "settings") {
    const pageTitle = "Settings";
    return (
      <JiraHostContext.Provider value={jiraHost}>
      <div className="flex h-screen flex-col bg-zinc-950">
        <header className="border-b border-zinc-800 px-4 py-3 flex items-center justify-between">
          <h1 className="text-lg font-bold text-zinc-100">Taskara — {pageTitle}</h1>
          <button onClick={() => setView("list")} className="text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">← Back</button>
        </header>
        <main className="flex-1 overflow-auto">
          <SettingsPage />
        </main>
      </div>
      </JiraHostContext.Provider>
    );
  }

  // The Login button only makes sense when OAuth is set up; with an API token it is a dead end.
  const oauthLoginAvailable = !!jiraSettings?.oauth_configured && jiraSettings?.auth_oauth_enabled !== false;

  return (
    <JiraHostContext.Provider value={jiraHost}>
    <div className="flex h-screen flex-col">
      {/* Auth error banner */}
      {authError && (
        <div className="bg-red-900/60 border-b border-red-700 px-4 py-2 text-sm text-red-200 flex items-center justify-between">
          <span>⚠️ Login failed: {authError}</span>
          <button onClick={() => setAuthError("")} className="text-red-300 hover:text-white cursor-pointer">✕</button>
        </div>
      )}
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
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200 cursor-pointer"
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
                className="whitespace-nowrap rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 cursor-pointer flex items-center gap-1"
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
            <button
              onClick={() => setCommandPaletteOpen(true)}
              className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-500 transition-colors hover:border-zinc-600 hover:text-zinc-400 cursor-pointer"
              aria-label="Open command palette"
              title="Search (Ctrl+K)"
            >
              <Icon name="search" className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden sm:inline rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 text-[10px]">⌘K</kbd>
            </button>
            <button
              onClick={() => setShowShortcutHelp(true)}
              className="hidden md:block rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-500 transition-colors hover:border-zinc-600 hover:text-zinc-400 cursor-pointer"
              aria-label="Show shortcuts"
              title="Shortcuts (?)"
            >
              ?
            </button>
            <button
              onClick={toggleTheme}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-500 transition-colors hover:border-zinc-600 hover:text-zinc-400 cursor-pointer"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} className="h-4 w-4" />
            </button>
            {/* Auth: Login/User button */}
            {isAuthenticated && authUser ? (
              <UserMenu
                user={authUser}
                jiraHost={jiraHost}
                theme={theme}
                onToggleTheme={toggleTheme}
                onSettings={() => setView("settings")}
                onSignOut={async () => {
                  if (!window.confirm(`Sign out as ${authUser.displayName}?`)) return;
                  await fetch(`${API}/auth/logout`, { method: "POST" });
                  refetchAuth();
                }}
                resources={authData?.resources}
                currentCloudId={authData?.cloud_id}
                onSwitchSite={async (cloudId: string) => {
                  await fetch(`${API}/auth/select-site`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ cloud_id: cloudId }),
                  });
                  refetchAuth();
                  // Invalidate all cached data for new site
                  appQueryClient.invalidateQueries();
                }}
              />
            ) : oauthLoginAvailable ? (
              <a
                href={`${API}/auth/login`}
                className="whitespace-nowrap rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 no-underline"
                aria-label="Login with Atlassian"
                title="Login with Atlassian"
              >
                Login
              </a>
            ) : null}
          </div>
            {/* Below lg the sidebar (☰) switches views; the tabs would eat vertical space */}
            <nav className="hidden items-center rounded-lg border border-zinc-700 bg-zinc-900 p-0.5 lg:flex" role="tablist" aria-label="View switcher">
              {([
                { id: "dashboard" as View, label: "Home", icon: "home" as IconName },
                { id: "list" as View, label: "List", icon: "list" as IconName },
                { id: "board" as View, label: "Board", icon: "board" as IconName },
                { id: "sprint" as View, label: "Sprint", icon: "sprint" as IconName },
              ]).map((v) => (
                <button
                  key={v.id}
                  role="tab"
                  aria-selected={view === v.id}
                  onClick={() => setView(v.id)}
                  className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors lg:flex-none ${
                    view === v.id
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                  }`}
                >
                  <Icon name={v.icon} className="h-4 w-4 shrink-0" />
                  {v.label}
                </button>
              ))}
            </nav>
        </div>
        {view !== "dashboard" && view !== "about" && view !== "settings" && (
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
    </JiraHostContext.Provider>
  );
}
