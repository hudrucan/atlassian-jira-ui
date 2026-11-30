import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdfRenderer, AttachmentViewerContext, AttachmentsContext } from "../../components/editor/AdfRenderer";
import { ErrorDisplay, LoadingSpinner } from "../../components/ui/Feedback";
import { Icon } from "../../components/ui/Icon";
import { API, CACHE_DETAIL } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import type { ConfluencePage, ConfluencePageSummary, ConfluenceSearchPage } from "../../types";
import { AttachmentViewer } from "../issue/AttachmentViewer";

/* ── Confluence (read-only) ──
 * Left: recently viewed pages, or search results while a query is typed; older results load as
 * the list scrolls. Right: the selected page (ADF body, images via the attachment proxy).
 * The page id lives in the URL (?page=), so Back/Forward and refresh work.
 */

const PAGE_SIZE = 25;

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function ConfluenceView({ pageId, onOpenPage }: { pageId: string | null; onOpenPage: (id: string | null) => void }) {
  return (
    <div className="flex h-full min-h-0" data-testid="confluence-view">
      <aside className={`${pageId ? "hidden md:flex" : "flex"} w-full min-h-0 flex-col border-zinc-800 md:w-80 md:shrink-0 md:border-r`}>
        <PageList selectedId={pageId} onSelect={onOpenPage} />
      </aside>
      <section className={`${pageId ? "block" : "hidden md:block"} min-h-0 min-w-0 flex-1 overflow-y-auto`}>
        {pageId ? (
          <PageReader key={pageId} pageId={pageId} onBack={() => onOpenPage(null)} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center text-sm text-zinc-500">
            <Icon name="file-text" className="mb-3 h-10 w-10 text-zinc-700" />
            Pick a page from the list, or search Confluence.
          </div>
        )}
      </section>
    </div>
  );
}

function PageList({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const q = useDebounced(query.trim(), 300);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const list = useInfiniteQuery({
    queryKey: ["confluence", q ? "search" : "recent", q],
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ start: String(pageParam), limit: String(PAGE_SIZE) });
      if (q) params.set("q", q);
      const res = await fetch(`${API}/api/confluence/${q ? "search" : "recent"}?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ConfluenceSearchPage>;
    },
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextStart ?? undefined,
    staleTime: CACHE_DETAIL,
  });
  const pages: ConfluencePageSummary[] = (list.data?.pages ?? []).flatMap((p) => p.results);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((x) => x.isIntersecting) && !isFetchingNextPage) fetchNextPage();
    }, { root: scrollRef.current, rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, pages.length]);

  return (
    <>
      <div className="border-b border-zinc-800 p-3">
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Confluence…"
            aria-label="Search Confluence"
            className="h-[34px] w-full rounded-md border border-zinc-700 bg-zinc-900 pl-8 pr-2.5 text-sm text-zinc-200 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
        <p className="mt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{q ? "Results" : "Recently viewed"}</p>
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto" data-testid="confluence-list">
        {list.isLoading && <p className="px-4 py-6 text-center text-sm text-zinc-500">Loading…</p>}
        {list.isError && (
          <p className="px-4 py-6 text-center text-sm text-red-400">
            Couldn't load pages. <button onClick={() => list.refetch()} className="underline cursor-pointer">Retry</button>
          </p>
        )}
        {list.isSuccess && pages.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-zinc-500">{q ? "No pages match." : "No recently viewed pages."}</p>
        )}
        <ul>
          {pages.map((p) => (
            <li key={p.id}>
              <button
                onClick={() => onSelect(p.id)}
                aria-current={p.id === selectedId ? "page" : undefined}
                className={`w-full px-4 py-2.5 text-left transition-colors hover:bg-zinc-800 cursor-pointer ${p.id === selectedId ? "bg-blue-600/10" : ""}`}
                data-testid="confluence-page-item"
              >
                <span className="block truncate text-sm font-medium text-zinc-200" title={p.title}>{p.title}</span>
                <span className="block truncate text-xs text-zinc-500">
                  {p.space.name || p.space.key}
                  {p.lastModified && ` · ${timeAgo(Date.parse(p.lastModified))}`}
                </span>
                {q && p.excerpt && <span className="mt-0.5 line-clamp-2 text-xs text-zinc-400">{p.excerpt}</span>}
              </button>
            </li>
          ))}
        </ul>
        {hasNextPage && (
          <div ref={sentinelRef} className="px-4 py-3 text-center">
            <button onClick={() => fetchNextPage()} disabled={isFetchingNextPage} className="text-xs text-zinc-400 hover:text-zinc-200 disabled:opacity-50 cursor-pointer">
              {isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          </div>
        )}
        {list.isSuccess && !hasNextPage && pages.length > 0 && (
          <p className="flex items-center gap-2 px-4 py-4 text-[11px] text-zinc-500" data-testid="confluence-list-end">
            <span className="h-px flex-1 bg-zinc-800" />
            {q ? "No more results" : "That's all recently viewed"}
            <span className="h-px flex-1 bg-zinc-800" />
          </p>
        )}
      </div>
    </>
  );
}

function PageReader({ pageId, onBack }: { pageId: string; onBack: () => void }) {
  const { data: page, isLoading, error } = useQuery({
    queryKey: ["confluence-page", pageId],
    queryFn: async () => {
      const res = await fetch(`${API}/api/confluence/pages/${pageId}`);
      if (!res.ok) throw new Error(res.status === 404 ? "Page not found (or no access)" : `${res.status}`);
      return res.json() as Promise<ConfluencePage>;
    },
    staleTime: CACHE_DETAIL,
  });
  const [viewerId, setViewerId] = useState<string | null>(null);
  const openAttachment = useCallback((id: string) => setViewerId(id), []);
  const closeViewer = useCallback(() => setViewerId(null), []);

  const back = (
    <button onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200 md:hidden cursor-pointer">
      <Icon name="chevron-left" className="h-3.5 w-3.5" /> Pages
    </button>
  );
  if (isLoading) return <div className="px-4 py-6 sm:px-6">{back}<LoadingSpinner message="Loading page…" /></div>;
  if (error || !page) return <div className="px-4 py-6 sm:px-6">{back}<ErrorDisplay error={(error as Error) ?? new Error("Page not found")} /></div>;

  const attachments = page.attachments ?? [];
  const edited = page.version.createdAt ? Date.parse(page.version.createdAt) : null;
  return (
    <AttachmentsContext.Provider value={attachments}>
      <AttachmentViewerContext.Provider value={openAttachment}>
        <article className="mx-auto max-w-4xl px-4 py-6 sm:px-6" data-testid="confluence-page">
          {back}
          <p className="mb-1 text-xs text-zinc-500">{page.space.name || page.space.key}</p>
          <div className="mb-2 flex items-start gap-3">
            <h1 className="mr-auto text-2xl font-bold text-zinc-100">{page.title}</h1>
            {page.url && (
              <a
                href={page.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-400 hover:border-zinc-600 hover:bg-zinc-800 hover:text-zinc-200"
              >
                Open in Confluence ↗
              </a>
            )}
          </div>
          <p className="mb-6 flex items-center gap-1.5 text-xs text-zinc-500">
            {page.version.author?.avatarUrl && <img src={page.version.author.avatarUrl} alt="" className="h-4 w-4 rounded-full" />}
            {page.version.author ? `Updated by ${page.version.author.displayName}` : "Updated"}
            {edited ? ` · ${new Date(edited).toLocaleString()}` : ""}
            {page.version.number ? ` · v${page.version.number}` : ""}
          </p>
          {page.adf ? <AdfRenderer node={page.adf} /> : <p className="text-sm italic text-zinc-600">This page is empty.</p>}
        </article>
        {viewerId && attachments.some((a) => a.id === viewerId) && (
          <AttachmentViewer
            attachments={attachments}
            index={attachments.findIndex((a) => a.id === viewerId)}
            onIndexChange={(i) => setViewerId(attachments[i]?.id ?? null)}
            onClose={closeViewer}
          />
        )}
      </AttachmentViewerContext.Provider>
    </AttachmentsContext.Provider>
  );
}
