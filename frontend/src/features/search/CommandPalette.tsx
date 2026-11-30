import { useContext, useEffect, useRef, useState } from "react";
import { Icon } from "../../components/ui/Icon";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { API } from "../../lib/api";
import { LinkRouterContext } from "../../lib/links";
import type { ConfluencePageSummary } from "../../types";

/* ── Command Palette ── */

export const RECENT_SEARCHES_KEY = "jira-ui-recent-searches";

export const MAX_RECENT_SEARCHES = 10;

/** Confluence pages shown under the issues. */
export const PALETTE_PAGE_LIMIT = 5;
/** With pages in the results, issues are capped so the Confluence group stays in view. */
export const PALETTE_ISSUE_LIMIT_WITH_PAGES = 8;

type PaletteItem = { kind: "issue"; issue: QuickSearchResult } | { kind: "page"; page: ConfluencePageSummary };

export interface QuickSearchResult {
  id: string;
  key: string;
  summary: string;
  status: string;
  statusCategory?: string;
  project: string;
}

export function CommandPalette({
  open,
  onClose,
  onSelectIssue,
  project,
}: {
  open: boolean;
  onClose: () => void;
  onSelectIssue: (key: string) => void;
  project: string;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<QuickSearchResult[]>([]);
  const [pages, setPages] = useState<ConfluencePageSummary[]>([]);
  const openInternal = useContext(LinkRouterContext);
  const searchSeq = useRef(0);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load recent searches from localStorage
  useEffect(() => {
    if (open) {
      try {
        const stored = localStorage.getItem(RECENT_SEARCHES_KEY);
        if (stored) setRecentSearches(JSON.parse(stored));
      } catch { /* ignore */ }
      setQuery("");
      setResults([]);
      setPages([]);
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  // Debounced search: issues and Confluence pages in parallel; each list shows as soon as it
  // arrives, and answers to an older query are ignored.
  useEffect(() => {
    if (!open) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!query.trim()) {
      setResults([]);
      setPages([]);
      setSelectedIndex(0);
      return;
    }

    setIsSearching(true);
    debounceRef.current = setTimeout(async () => {
      const seq = ++searchSeq.current;
      const q = query.trim();
      const issueParams = new URLSearchParams({ q });
      if (project) issueParams.set("project", project);
      const issues = fetch(`${API}/api/search/quick?${issueParams}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (seq === searchSeq.current && data) setResults(data.issues || []);
        })
        .catch(() => {});
      const confluence = fetch(`${API}/api/confluence/search?${new URLSearchParams({ q, limit: String(PALETTE_PAGE_LIMIT) })}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (seq === searchSeq.current) setPages(((data?.results ?? []) as ConfluencePageSummary[]).slice(0, PALETTE_PAGE_LIMIT));
        })
        .catch(() => {});
      setSelectedIndex(0);
      await Promise.all([issues, confluence]);
      if (seq === searchSeq.current) setIsSearching(false);
    }, 300);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, open, project]);

  const shownIssues = pages.length > 0 ? results.slice(0, PALETTE_ISSUE_LIMIT_WITH_PAGES) : results;
  const items: PaletteItem[] = [
    ...shownIssues.map((issue) => ({ kind: "issue" as const, issue })),
    ...pages.map((page) => ({ kind: "page" as const, page })),
  ];

  const saveRecentSearch = (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    const updated = [trimmed, ...recentSearches.filter((s) => s !== trimmed)].slice(0, MAX_RECENT_SEARCHES);
    setRecentSearches(updated);
    try {
      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch { /* ignore */ }
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch { /* ignore */ }
  };

  const selectResult = (key: string) => {
    if (query.trim()) saveRecentSearch(query.trim());
    onSelectIssue(key);
    onClose();
  };

  const selectPage = (id: string) => {
    if (query.trim()) saveRecentSearch(query.trim());
    openInternal?.({ kind: "page", id });
    onClose();
  };

  const selectItem = (item: PaletteItem) => (item.kind === "issue" ? selectResult(item.issue.key) : selectPage(item.page.id));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (selectedIndex >= 0 && selectedIndex < items.length) selectItem(items[selectedIndex]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const handleRecentClick = (term: string) => {
    setQuery(term);
  };

  if (!open) return null;

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 pt-[15vh] sm:pt-[20vh]"
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
      role="dialog"
      aria-label="Command palette"
    >
      <div className="w-full max-w-lg md:max-w-2xl lg:max-w-3xl mx-4 rounded-xl border border-zinc-700 bg-zinc-900 shadow-2xl overflow-hidden">
        {/* Search input */}
        <div className="flex items-center gap-2 border-b border-zinc-700 px-4 py-3">
          <Icon name="search" className="h-4 w-4 text-zinc-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search issues and Confluence..."
            aria-label="Search issues and Confluence"
            className="flex-1 bg-transparent text-sm text-zinc-200 placeholder-zinc-500 focus:outline-none"
          />
          <kbd className="hidden sm:inline-block rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-500">
            ESC
          </kbd>
        </div>

        {/* Results / Recent searches */}
        <div className="max-h-[60vh] overflow-y-auto" role="listbox" aria-label="Search results">
          {query.trim() ? (
            <>
              {isSearching && items.length === 0 && (
                <div className="px-4 py-6 text-center text-sm text-zinc-500">Searching...</div>
              )}
              {!isSearching && items.length === 0 && query.trim() && (
                <div className="px-4 py-6 text-center text-sm text-zinc-500">No results found</div>
              )}
              {shownIssues.length > 0 && pages.length > 0 && (
                <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Issues</div>
              )}
              {shownIssues.map((result, i) => (
                <button
                  key={result.id}
                  role="option"
                  aria-selected={i === selectedIndex}
                  onClick={() => selectResult(result.key)}
                  className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                    i === selectedIndex ? "bg-blue-600/20 text-zinc-100" : "text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  <span className="font-mono text-xs text-blue-400 shrink-0">{result.key}</span>
                  <span className="flex-1 truncate">{result.summary}</span>
                  <StatusBadge status={result.status} category={result.statusCategory} />
                  {result.project && (
                    <span className="text-xs text-zinc-500 shrink-0">{result.project}</span>
                  )}
                </button>
              ))}
              {pages.length > 0 && (
                <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Confluence</div>
              )}
              {pages.map((page, j) => {
                const i = shownIssues.length + j;
                return (
                  <button
                    key={`page-${page.id}`}
                    role="option"
                    aria-selected={i === selectedIndex}
                    onClick={() => selectPage(page.id)}
                    className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                      i === selectedIndex ? "bg-blue-600/20 text-zinc-100" : "text-zinc-300 hover:bg-zinc-800"
                    }`}
                    data-testid="palette-page"
                  >
                    <Icon name="file-text" className="h-4 w-4 shrink-0 text-blue-400" />
                    <span className="flex-1 truncate">{page.title}</span>
                    {(page.space.name || page.space.key) && <span className="text-xs text-zinc-500 shrink-0">{page.space.name || page.space.key}</span>}
                  </button>
                );
              })}
            </>
          ) : (
            <>
              {recentSearches.length > 0 && (
                <>
                  <div className="flex items-center justify-between px-4 pt-3 pb-1">
                    <span className="text-xs text-zinc-500">Recent searches</span>
                    <button
                      onClick={clearRecentSearches}
                      className="text-xs text-zinc-600 hover:text-zinc-400 transition-colors cursor-pointer"
                      aria-label="Clear recent searches"
                    >
                      Clear
                    </button>
                  </div>
                  {recentSearches.map((term) => (
                    <button
                      key={term}
                      onClick={() => handleRecentClick(term)}
                      className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer"
                      role="option"
                      aria-selected={false}
                    >
                      <Icon name="clock" className="h-4 w-4 text-zinc-600" />
                      <span>{term}</span>
                    </button>
                  ))}
                </>
              )}
              {recentSearches.length === 0 && (
                <div className="px-4 py-6 text-center text-sm text-zinc-500">
                  Type to search issues and Confluence...
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer hint */}
        <div className="border-t border-zinc-800 px-4 py-2 text-[11px] text-zinc-600 flex gap-4">
          <span>↑↓ Navigate</span>
          <span>↵ Open</span>
          <span>ESC Close</span>
        </div>
      </div>
    </div>
  );
}
