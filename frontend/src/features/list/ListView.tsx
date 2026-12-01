import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { EmptyState, ErrorDisplay, LoadingSpinner } from "../../components/ui/Feedback";
import { OpenInJira } from "../../components/ui/OpenInJira";
import { IssueTypeIcon, PriorityIcon, StatusBadge } from "../../components/ui/StatusBadge";
import { API, CACHE_LIST } from "../../lib/api";
import { usePersistentState } from "../../lib/storage";
import type { Filters, Issue, SortField, SortOrder } from "../../types";

export const COLUMNS: { label: string; field: SortField }[] = [
  { label: "Key", field: "key" },
  { label: "Type", field: "type" },
  { label: "Summary", field: "summary" },
  { label: "Status", field: "status" },
  { label: "Priority", field: "priority" },
  { label: "Assignee", field: "assignee" },
  { label: "Updated", field: "updated" },
];

export function SortIndicator({ field, sortBy, sortOrder }: { field: SortField; sortBy: SortField; sortOrder: SortOrder }) {
  const active = field === sortBy;
  const label = !active ? "Not sorted" : sortOrder === "ASC" ? "Sorted ascending" : "Sorted descending";
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 12 12"
      className={`ml-1 inline-block h-3 w-3 align-[-1px] transition-colors ${active ? "text-blue-400" : "text-zinc-600 group-hover:text-zinc-400"}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {(!active || sortOrder === "ASC") && <path d="M3.5 5 6 2.5 8.5 5" />}
      {(!active || sortOrder === "DESC") && <path d="M3.5 7 6 9.5 8.5 7" />}
    </svg>
  );
}

export const PAGE_SIZE = 50;

export function ListView({ project, filters, onIssuesLoaded, onSelectIssue,  selectedIssueIds, onSelectionChange }: { project: string; filters: Filters; onIssuesLoaded?: (issues: Issue[]) => void; onSelectIssue?: (key: string) => void; selectedIssueIds: Set<string>; onSelectionChange: (ids: Set<string>) => void }) {
  const [sortBy, setSortBy] = usePersistentState<SortField>("jira-ui-list-sort-by", "updated", (v) =>
    COLUMNS.some((c) => c.field === v));
  const [sortOrder, setSortOrder] = usePersistentState<SortOrder>("jira-ui-list-sort-order", "DESC", (v) => v === "ASC" || v === "DESC");
  const handleSort = (field: SortField) => {
    if (field === sortBy) {
      setSortOrder((prev) => (prev === "ASC" ? "DESC" : "ASC"));
    } else {
      setSortBy(field);
      setSortOrder("ASC");
    }
  };

  // Jira pages with an opaque token, so the list grows as you scroll instead of having page numbers.
  const { data: pages, isLoading, error, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ["issues", project, sortBy, sortOrder, filters.status, filters.type, filters.assignee, "list"],
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ max_results: String(PAGE_SIZE), sort_by: sortBy, sort_order: sortOrder });
      if (project) params.set("project", project);
      if (filters.status) params.set("status", filters.status);
      if (filters.type) params.set("type", filters.type);
      if (filters.assignee) params.set("assignee", filters.assignee);
      if (pageParam) params.set("next_page_token", pageParam);
      const res = await fetch(`${API}/api/issues?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ issues: Issue[]; nextPageToken?: string | null }>;
    },
    initialPageParam: "",
    getNextPageParam: (last) => last.nextPageToken || undefined,
    staleTime: CACHE_LIST,
  });
  const issues = useMemo(() => pages?.pages.flatMap((p) => p.issues) ?? [], [pages]);
  const data = pages ? { issues } : undefined;

  // Load the next page when the end of the list scrolls into view.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) fetchNextPage();
    }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, issues.length]);

  useEffect(() => {
    if (pages) onIssuesLoaded?.(issues);
  }, [pages, issues, onIssuesLoaded]);


  if (isLoading)
    return <LoadingSpinner message="Loading issues…" />;
  if (error) return <ErrorDisplay error={error as Error} />;

  if (data && data.issues.length === 0) {
    return (
      <EmptyState
        icon="inbox"
        title="No issues found"
        description={project ? `No issues match your current filters in project ${project}.` : "No issues match your current filters. Try adjusting your filters or create a new issue."}
        actionLabel="Clear filters"
        onAction={() => {}}
      />
    );
  }

  return (
    <div className="overflow-x-auto">
      {/* sm+: single-line rows; narrower screens scroll sideways (like the board) instead of wrapping */}
      <table className="block sm:table w-full sm:min-w-[860px] text-left text-sm sm:[&_td]:whitespace-nowrap">
        <thead className="hidden sm:table-header-group border-b border-zinc-800 text-zinc-400">
          <tr>
            <th className="py-3 pl-6 pr-2 w-8">
              <input
                type="checkbox"
                aria-label="Select all issues"
                checked={data?.issues != null && data.issues.length > 0 && data.issues.every((i) => selectedIssueIds.has(i.key))}
                onChange={(e) => {
                  if (e.target.checked && data?.issues) {
                    onSelectionChange(new Set([...selectedIssueIds, ...data.issues.map((i) => i.key)]));
                  } else if (data?.issues) {
                    const next = new Set(selectedIssueIds);
                    data.issues.forEach((i) => next.delete(i.key));
                    onSelectionChange(next);
                  }
                }}
                className="accent-blue-600 cursor-pointer"
              />
            </th>
            {COLUMNS.map((col, i) => (
              <th
                key={col.field}
                className={`group cursor-pointer select-none whitespace-nowrap py-3 pl-4 ${i === COLUMNS.length - 1 ? "pr-6" : "pr-4"} font-medium transition-colors hover:text-zinc-200`}
                onClick={() => handleSort(col.field)}
                aria-sort={sortBy === col.field ? (sortOrder === "ASC" ? "ascending" : "descending") : "none"}
              >
                {col.label}
                <SortIndicator field={col.field} sortBy={sortBy} sortOrder={sortOrder} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="block sm:table-row-group">
          {data?.issues.map((issue) => (
            <tr
              key={issue.id}
              className={`flex flex-wrap sm:table-row items-center gap-x-3 gap-y-0.5 sm:gap-0 border-b border-zinc-800 sm:border-zinc-900 px-4 sm:px-0 py-3 sm:py-0 transition-colors cursor-pointer ${selectedIssueIds.has(issue.key) ? "bg-blue-900/20" : ""} hover:bg-zinc-900/50`}
              onClick={() => onSelectIssue?.(issue.key)}
            >
              <td className="sm:table-cell sm:py-3 sm:pl-6 sm:pr-2 order-first sm:order-none">
                <input
                  type="checkbox"
                  aria-label={`Select ${issue.key}`}
                  checked={selectedIssueIds.has(issue.key)}
                  onChange={(e) => {
                    e.stopPropagation();
                    const next = new Set(selectedIssueIds);
                    if (e.target.checked) next.add(issue.key);
                    else next.delete(issue.key);
                    onSelectionChange(next);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="accent-blue-600 cursor-pointer"
                />
              </td>
              <td className="w-full sm:w-auto sm:table-cell sm:px-4 sm:py-3 font-mono text-blue-400 text-base sm:text-sm order-1 sm:order-none">
                {issue.key} <OpenInJira path={`/browse/${issue.key}`} className="text-xs" />
              </td>
              <td className="sm:table-cell sm:px-4 sm:py-3 text-zinc-400 text-xs sm:text-sm order-3 sm:order-none" title={issue.type?.name}>
                <span className="inline-flex max-w-full items-center gap-1.5 sm:max-w-[9rem]">
                  <IssueTypeIcon type={issue.type} />
                  <span className="truncate">{issue.type?.name}</span>
                </span>
              </td>
              <td className="w-full sm:w-auto sm:table-cell sm:px-4 sm:py-3 order-2 sm:order-none mb-1 sm:mb-0" title={issue.summary}>
                {/* max-width on a <td> is ignored by auto table layout; truncate an inner block instead */}
                <span className="sm:block sm:max-w-[28rem] sm:truncate">{issue.summary}</span>
              </td>
              <td className="sm:table-cell sm:px-4 sm:py-3 order-3 sm:order-none">
                <StatusBadge status={issue.status?.name} category={issue.status?.category} />
              </td>
              <td className="sm:table-cell sm:px-4 sm:py-3 order-3 sm:order-none">
                <PriorityIcon priority={issue.priority?.name} />
              </td>
              <td className="sm:table-cell sm:px-4 sm:py-3 text-zinc-400 text-xs sm:text-sm order-3 sm:order-none" title={issue.assignee?.displayName || undefined}>
                <span className="sm:block sm:max-w-[12rem] sm:truncate">{issue.assignee?.displayName || "—"}</span>
              </td>
              <td className="sm:table-cell sm:py-3 sm:pl-4 sm:pr-6 text-zinc-500 text-xs sm:text-sm order-3 sm:order-none ml-auto sm:ml-0">
                {issue.updated?.substring(0, 10) || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* Next page loading: placeholder rows shaped like issues, where they will appear */}
      {isFetchingNextPage && (
        <div aria-label="Loading more issues" role="status" data-testid="list-loading-more">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex animate-pulse items-center gap-4 border-b border-zinc-900 px-4 py-3.5 sm:px-6">
              <div className="h-3.5 w-3.5 rounded bg-zinc-800" />
              <div className="h-3 w-20 rounded bg-zinc-800" />
              <div className="hidden h-3 w-16 rounded bg-zinc-800 sm:block" />
              <div className="h-3 flex-1 rounded bg-zinc-800" style={{ maxWidth: `${[60, 45, 52][i]}%` }} />
              <div className="hidden h-5 w-20 rounded-full bg-zinc-800 sm:block" />
            </div>
          ))}
        </div>
      )}
      <div ref={sentinelRef} className="flex items-center justify-center gap-3 px-4 py-4 text-sm text-zinc-500" data-testid="list-footer">
        {hasNextPage ? (
          !isFetchingNextPage && (
            <button
              onClick={() => fetchNextPage()}
              className="rounded-md border border-zinc-700 px-3 py-1 text-sm transition-colors hover:bg-zinc-800 cursor-pointer"
            >
              {`${issues.length} loaded · Load more`}
            </button>
          )
        ) : (
          <span>{issues.length} {issues.length === 1 ? "issue" : "issues"}</span>
        )}
      </div>
    </div>
  );
}
