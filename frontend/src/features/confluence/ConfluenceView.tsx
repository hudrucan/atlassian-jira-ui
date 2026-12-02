import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdfRenderer, AttachmentViewerContext, AttachmentsContext, InlineCommentsContext } from "../../components/editor/AdfRenderer";
import { ErrorDisplay, LoadingSpinner } from "../../components/ui/Feedback";
import { Icon } from "../../components/ui/Icon";
import { API, CACHE_DETAIL } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import { useDebounced } from "../../lib/hooks";
import { usePersistentState } from "../../lib/storage";
import type {
  ConfluenceComment,
  ConfluenceComments,
  ConfluencePage,
  ConfluencePageSummary,
  ConfluenceSearchPage,
  ConfluenceTreeNode,
  ConfluenceTreePage,
} from "../../types";
import { AttachmentViewer } from "../issue/AttachmentViewer";
import { RelativeTime } from "../../components/ui/RelativeTime";
import { CommentBody, CommentFrame, CopyCommentLink, REPLIES_CLASS, ShowMoreReplies, ThreadRow, visibleReplies } from "../../components/comments/Thread";

/* ── Confluence (read-only) ──
 * Left: recently viewed pages, or search results while a query is typed; older results load as
 * the list scrolls. Right: the selected page (ADF body, images via the attachment proxy).
 * The page id lives in the URL (?page=), so Back/Forward and refresh work.
 */

const PAGE_SIZE = 25;

/** A comment to scroll to and highlight (from a notification); the nonce re-triggers for the same id. */
export type FocusComment = { id: string; nonce: number } | null;

export function ConfluenceView({ pageId, onOpenPage, focusComment = null }: {
  pageId: string | null;
  onOpenPage: (id: string | null) => void;
  focusComment?: FocusComment;
}) {
  // Desktop: the page list can be folded away to read full width (remembered); with no page open it always shows.
  const [listOpen, setListOpen] = usePersistentState("jira-ui-confluence-list-open", true, (v) => typeof v === "boolean");
  const showList = listOpen || !pageId;
  return (
    <div className="flex h-full min-h-0" data-testid="confluence-view">
      <aside
        className={`${pageId ? "hidden" : "flex"} ${showList ? "md:flex" : "md:hidden"} w-full min-h-0 flex-col border-zinc-800 md:w-80 md:shrink-0 md:border-r`}
        data-testid="confluence-sidebar"
      >
        <Sidebar pageId={pageId} onSelect={onOpenPage} />
      </aside>
      <section className={`${pageId ? "block" : "hidden md:block"} min-h-0 min-w-0 flex-1 overflow-y-auto`}>
        {pageId ? (
          <PageReader key={pageId} pageId={pageId} focusComment={focusComment} onBack={() => onOpenPage(null)} listOpen={showList} onToggleList={() => setListOpen(!showList)} />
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
        <p className="mt-3.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{q ? "Results" : "Recently viewed"}</p>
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

export async function fetchPage(pageId: string): Promise<ConfluencePage> {
  const res = await fetch(`${API}/api/confluence/pages/${pageId}`);
  if (!res.ok) throw new Error(res.status === 404 ? "Page not found (or no access)" : `${res.status}`);
  return res.json() as Promise<ConfluencePage>;
}

type SidebarMode = "recent" | "tree";

/** Left pane: Recent/search, or the open page's space tree (like Confluence's sidebar). */
function Sidebar({ pageId, onSelect }: { pageId: string | null; onSelect: (id: string) => void }) {
  const [mode, setMode] = usePersistentState<SidebarMode>("jira-ui-confluence-sidebar", "recent", (v) => v === "recent" || v === "tree");
  // Same query as the reader, so this costs no extra request. While the next page loads, keep the
  // previous one: otherwise the tree would vanish (flip to Recent) and rebuild on every click.
  const { data: page } = useQuery({
    queryKey: ["confluence-page", pageId],
    queryFn: () => fetchPage(pageId!),
    enabled: !!pageId,
    staleTime: CACHE_DETAIL,
    placeholderData: keepPreviousData,
  });
  const treeAvailable = !!page?.homepageId;
  const active: SidebarMode = mode === "tree" && treeAvailable ? "tree" : "recent";
  const tab = (m: SidebarMode, label: string, disabled = false) => (
    <button
      role="tab"
      aria-selected={active === m}
      disabled={disabled}
      onClick={() => setMode(m)}
      title={disabled ? "Open a page to browse its space" : undefined}
      className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${active === m ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}
    >
      {label}
    </button>
  );
  return (
    <>
      <div className="flex gap-1 border-b border-zinc-800 px-3 py-2" role="tablist" aria-label="Confluence sidebar">
        {tab("recent", "Recent")}
        {tab("tree", "Space tree", !treeAvailable)}
      </div>
      {active === "tree" && page?.homepageId ? (
        <SpaceTree key={page.homepageId} page={page} currentId={pageId ?? page.id} onSelect={onSelect} />
      ) : (
        <PageList selectedId={pageId} onSelect={onSelect} />
      )}
    </>
  );
}

/** `currentId` is the page just picked (highlighted at once); `page` may still be the previous one while it loads. */
function SpaceTree({ page, currentId, onSelect }: { page: ConfluencePage; currentId: string; onSelect: (id: string) => void }) {
  // Path to the open page starts expanded (the home page is the root, not a row).
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set((page.ancestors ?? []).map((a) => a.id)));
  useEffect(() => {
    setExpanded((prev) => {
      const next = new Set(prev);
      (page.ancestors ?? []).forEach((a) => next.add(a.id));
      return next.size === prev.size ? prev : next;
    });
  }, [page.ancestors]);
  const toggle = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto py-2" data-testid="confluence-tree">
      <button
        onClick={() => onSelect(page.homepageId!)}
        className={`mx-2 mb-1 flex w-[calc(100%-1rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer ${currentId === page.homepageId ? "bg-blue-600/15" : ""}`}
        title="Space home"
      >
        <Icon name="home" className="h-4 w-4 shrink-0 text-zinc-400" />
        <span className="truncate">{page.space.name || page.space.key || "Space"}</span>
      </button>
      <TreeLevel kind="page" id={page.homepageId!} depth={0} currentId={currentId} expanded={expanded} onToggle={toggle} onSelect={onSelect} />
    </div>
  );
}

function TreeLevel({
  kind,
  id,
  depth,
  currentId,
  expanded,
  onToggle,
  onSelect,
}: {
  kind: "page" | "folder";
  id: string;
  depth: number;
  currentId: string;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
}) {
  const q = useInfiniteQuery({
    queryKey: ["confluence-tree", kind, id],
    queryFn: async ({ pageParam }) => {
      const res = await fetch(`${API}/api/confluence/tree/${kind}/${id}${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ConfluenceTreePage>;
    },
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor || undefined,
    staleTime: CACHE_DETAIL,
  });
  const items = (q.data?.pages ?? []).flatMap((p) => p.items);
  const pad = { paddingLeft: `${depth * 14 + 12}px` };

  if (q.isLoading) return <p className="py-1 text-xs text-zinc-500" style={pad}>Loading…</p>;
  if (q.isError) return <p className="py-1 text-xs text-red-400" style={pad}>Couldn't load.</p>;
  if (items.length === 0) return depth > 0 ? <p className="py-1 text-xs italic text-zinc-600" style={pad}>No pages</p> : null;

  return (
    <ul role={depth === 0 ? "tree" : "group"} aria-label={depth === 0 ? "Space pages" : undefined}>
      {items.map((node) => (
        <TreeItem key={node.id} node={node} depth={depth} currentId={currentId} expanded={expanded} onToggle={onToggle} onSelect={onSelect} />
      ))}
      {q.hasNextPage && (
        <li style={pad}>
          <button onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage} className="py-1 text-xs text-blue-400 hover:text-blue-300 disabled:opacity-50 cursor-pointer">
            {q.isFetchingNextPage ? "Loading…" : "More…"}
          </button>
        </li>
      )}
    </ul>
  );
}

function TreeItem({
  node,
  depth,
  currentId,
  expanded,
  onToggle,
  onSelect,
}: {
  node: ConfluenceTreeNode;
  depth: number;
  currentId: string;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
}) {
  const open = expanded.has(node.id);
  const current = node.id === currentId;
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Only scrolls when the row is off-screen (e.g. the path was just expanded on load).
    if (current) rowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [current]);

  return (
    <li role="treeitem" aria-expanded={open} aria-selected={current} data-testid="confluence-tree-item">
      <div
        ref={rowRef}
        className={`group flex items-center gap-1 pr-2 text-sm ${current ? "bg-blue-600/15 text-blue-300" : "text-zinc-300 hover:bg-zinc-800"}`}
        style={{ paddingLeft: `${depth * 14 + 4}px` }}
      >
        <button
          onClick={() => onToggle(node.id)}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-zinc-700 hover:text-zinc-200 cursor-pointer"
          aria-label={open ? `Collapse ${node.title}` : `Expand ${node.title}`}
        >
          <Icon name={open ? "chevron-down" : "chevron-right"} className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => (node.type === "folder" ? onToggle(node.id) : onSelect(node.id))}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left cursor-pointer"
          title={node.title}
        >
          <Icon name={node.type === "folder" ? "folder" : "file-text"} className={`h-3.5 w-3.5 shrink-0 ${node.type === "folder" ? "text-amber-400/80" : "text-zinc-500"}`} />
          <span className={`truncate ${current ? "font-medium" : ""}`}>{node.title}</span>
        </button>
      </div>
      {open && (
        <TreeLevel kind={node.type} id={node.id} depth={depth + 1} currentId={currentId} expanded={expanded} onToggle={onToggle} onSelect={onSelect} />
      )}
    </li>
  );
}

function PageReader({
  pageId,
  focusComment,
  onBack,
  listOpen,
  onToggleList,
}: {
  pageId: string;
  focusComment: FocusComment;
  onBack: () => void;
  listOpen: boolean;
  onToggleList: () => void;
}) {
  const { data: page, isLoading, error } = useQuery({
    queryKey: ["confluence-page", pageId],
    queryFn: () => fetchPage(pageId),
    staleTime: CACHE_DETAIL,
  });
  const [viewerId, setViewerId] = useState<string | null>(null);
  const openAttachment = useCallback((id: string) => setViewerId(id), []);
  // The backend remembers pages opened here (Confluence doesn't count API reads as views); put it
  // at the top of the cached Recent lists too, rather than refetching them.
  const queryClient = useQueryClient();
  useEffect(() => {
    if (page) rememberViewed(queryClient, { id: page.id, title: page.title, space: page.space, excerpt: "", lastModified: page.version.createdAt ?? null, url: page.url ?? null });
  }, [queryClient, page]);
  // Inline comments ↔ the page text they're on (same query as the comments below: no extra call).
  const { data: comments } = usePageComments(pageId);
  const refToComment = useMemo(() => new Map((comments?.inline ?? []).filter((c) => c.markerRef && !c.resolved).map((c) => [c.markerRef!, c.id])), [comments]);
  const [activeRef, setActiveRef] = useState<string | null>(null);
  const [textFocus, setTextFocus] = useState<FocusComment>(null);
  useEffect(() => {
    if (!activeRef) return;
    const t = setTimeout(() => setActiveRef(null), 2500);
    return () => clearTimeout(t);
  }, [activeRef]);
  const inlineCtx = useMemo(() => ({
    open: new Set(refToComment.keys()),
    active: activeRef,
    onOpen: (ref: string) => {
      const id = refToComment.get(ref);
      if (!id) return;
      setActiveRef(ref);
      setTextFocus({ id, nonce: Date.now() });
    },
  }), [refToComment, activeRef]);
  const showInPage = useCallback((ref: string) => {
    setActiveRef(ref);
    document.querySelector(`[data-annotation="${CSS.escape(ref)}"]`)?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, []);
  // The newest request wins: a notification's comment or a click on highlighted text.
  const focus = textFocus && (!focusComment || textFocus.nonce > focusComment.nonce) ? textFocus : focusComment;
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
        <article className={`mx-auto px-4 py-6 sm:px-6 ${listOpen ? "max-w-4xl" : "max-w-6xl"}`} data-testid="confluence-page">
          {back}
          <div className="mb-1 flex items-center gap-2">
            <button
              onClick={onToggleList}
              className="hidden rounded-md border border-zinc-700 p-1 text-zinc-400 transition-colors hover:border-zinc-600 hover:bg-zinc-800 hover:text-zinc-200 md:inline-flex cursor-pointer"
              aria-label={listOpen ? "Hide page list" : "Show page list"}
              title={listOpen ? "Hide page list" : "Show page list"}
              aria-pressed={!listOpen}
            >
              <Icon name="panel-left" className="h-4 w-4" />
            </button>
            <p className="text-xs text-zinc-500">{page.space.name || page.space.key}</p>
          </div>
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
            {edited ? <> · <RelativeTime iso={page.version.createdAt} /></> : ""}
            {page.version.number ? ` · v${page.version.number}` : ""}
          </p>
          <InlineCommentsContext.Provider value={inlineCtx}>
            {page.adf ? <AdfRenderer node={page.adf} /> : <p className="text-sm italic text-zinc-600">This page is empty.</p>}
          </InlineCommentsContext.Provider>
          <PageComments pageId={page.id} pageUrl={page.url} focusComment={focus} anchored={inlineCtx.open} onShowInPage={showInPage} />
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

function rememberViewed(queryClient: QueryClient, item: ConfluencePageSummary) {
  const front = (list: ConfluencePageSummary[]) => [item, ...list.filter((p) => p.id !== item.id)];
  queryClient.setQueryData<ConfluenceSearchPage>(["home-confluence"], (d) => d && { ...d, results: front(d.results) });
  queryClient.setQueryData<InfiniteData<ConfluenceSearchPage>>(["confluence", "recent", ""], (d) => d && {
    ...d,
    pages: d.pages.map((pg, i) => ({ ...pg, results: i === 0 ? front(pg.results) : pg.results.filter((p) => p.id !== item.id) })),
  });
}

/* ── Page comments (read-only) ── */

/** A page's comments (footer and inline, with replies) in one backend call; shared by the page text and the list. */
function usePageComments(pageId: string) {
  return useQuery({
    queryKey: ["confluence-comments", pageId],
    queryFn: async () => {
      const res = await fetch(`${API}/api/confluence/pages/${pageId}/comments`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ConfluenceComments>;
    },
    staleTime: CACHE_DETAIL,
  });
}

function PageComments({ pageId, pageUrl, focusComment, anchored, onShowInPage }: {
  pageId: string;
  /** The page on Confluence, for each comment's "copy link". */
  pageUrl?: string | null;
  focusComment: FocusComment;
  /** Annotation ids that are highlighted in the page text (open inline comments). */
  anchored: Set<string>;
  onShowInPage: (ref: string) => void;
}) {
  const { data, isLoading, isError, refetch } = usePageComments(pageId);
  const footer = data?.footer ?? [];
  const inline = data?.inline ?? [];
  const count = (list: ConfluenceComment[]) => list.reduce((n, c) => n + 1 + (c.replies?.length ?? 0), 0);

  // Opened from a notification: once the comments are in, scroll to that one and highlight it briefly.
  // (All of a page's comments come in one response, so there is nothing more to load.)
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const handledNonce = useRef<number | null>(null);
  const focusLoaded = !!focusComment && [...footer, ...inline].some((c) => c.id === focusComment.id || c.replies?.some((r) => r.id === focusComment.id));
  useEffect(() => {
    if (!focusComment || !focusLoaded || handledNonce.current === focusComment.nonce) return;
    handledNonce.current = focusComment.nonce;
    setHighlightId(focusComment.id);
    requestAnimationFrame(() => document.getElementById(`cf-comment-${focusComment.id}`)?.scrollIntoView?.({ behavior: "smooth", block: "center" }));
  }, [focusComment, focusLoaded]);
  useEffect(() => {
    if (!highlightId) return;
    const t = setTimeout(() => setHighlightId(null), 2500);
    return () => clearTimeout(t);
  }, [highlightId]);

  return (
    <section className="mt-10 border-t border-zinc-800 pt-6" data-testid="confluence-comments">
      <h2 className="mb-3 text-sm font-semibold text-zinc-200">Comments{data ? ` (${count(footer)})` : ""}</h2>
      {isLoading && <p className="text-xs text-zinc-500">Loading comments…</p>}
      {isError && (
        <p className="text-xs text-red-400">
          Couldn't load comments. <button onClick={() => refetch()} className="underline cursor-pointer">Retry</button>
        </p>
      )}
      {data && footer.length === 0 && <p className="text-xs text-zinc-500" data-testid="confluence-no-comments">No comments.</p>}
      <ul className="space-y-4">
        {footer.map((c) => <CommentThread key={c.id} comment={c} highlightId={highlightId} pageUrl={pageUrl} />)}
      </ul>

      {inline.length > 0 && (
        <>
          <h2 className="mb-3 mt-8 text-sm font-semibold text-zinc-200">Inline comments ({count(inline)})</h2>
          <ul className="space-y-4" data-testid="confluence-inline-comments">
            {inline.map((c) => <CommentThread key={c.id} comment={c} highlightId={highlightId} pageUrl={pageUrl} onShowInPage={c.markerRef && anchored.has(c.markerRef) ? () => onShowInPage(c.markerRef!) : undefined} />)}
          </ul>
        </>
      )}
      <p className="mt-4 text-[11px] text-zinc-600">Read-only — reply or comment in Confluence.</p>
    </section>
  );
}

function CommentThread({ comment: c, highlightId, pageUrl, onShowInPage }: { comment: ConfluenceComment; highlightId: string | null; pageUrl?: string | null; onShowInPage?: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const { shown, hiddenCount } = visibleReplies(c.replies ?? [], expanded, highlightId);
  return (
    <li className={c.resolved ? "opacity-60" : undefined} data-testid="confluence-comment">
      {c.selection && (onShowInPage ? (
        // The text it was made on: tap to jump to it in the page (where it's highlighted).
        <button
          onClick={onShowInPage}
          className="mb-1 flex w-full items-start gap-1.5 rounded-md bg-amber-400/10 px-2 py-1 text-left text-xs text-zinc-300 hover:bg-amber-400/20 cursor-pointer"
          title="Show in page"
          data-testid="show-in-page"
        >
          <Icon name="chevron-up" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="line-clamp-2 italic">{c.selection}</span>
        </button>
      ) : (
        <p className="mb-1 line-clamp-2 px-2 text-xs italic text-zinc-500" title={c.selection}>“{c.selection}”</p>
      ))}
      <ConfluenceCommentCard comment={c} resolved={c.resolved} highlighted={highlightId === c.id} pageUrl={pageUrl} />
      {!!c.replies?.length && (
        <ul className={REPLIES_CLASS}>
          {hiddenCount > 0 && <ShowMoreReplies count={hiddenCount} onClick={() => setExpanded(true)} />}
          {shown.map((r, i) => (
            <ThreadRow key={r.id} last={i === shown.length - 1}>
              <ConfluenceCommentCard comment={r} highlighted={highlightId === r.id} pageUrl={pageUrl} reply />
            </ThreadRow>
          ))}
        </ul>
      )}
    </li>
  );
}

/** A comment's link on Confluence: the page, focused on that comment (footer or inline). */
export function confluenceCommentUrl(pageUrl: string, commentId: string) {
  const url = new URL(pageUrl);
  url.searchParams.set("focusedCommentId", commentId);
  url.hash = `comment-${commentId}`;
  return url.toString();
}

/** Read-only, laid out like a Jira comment (reply or comment in Confluence itself). */
function ConfluenceCommentCard({ comment: c, resolved, highlighted = false, reply = false, pageUrl }: { comment: ConfluenceComment; resolved?: boolean; highlighted?: boolean; reply?: boolean; pageUrl?: string | null }) {
  return (
    <CommentFrame
      domId={`cf-comment-${c.id}`}
      author={c.author}
      created={c.created}
      highlighted={highlighted}
      reply={reply}
      testId="confluence-comment-card"
      badges={resolved && <span className="rounded bg-green-500/15 px-1.5 text-green-400">Resolved</span>}
    >
      <CommentBody adf={c.adf} open={highlighted} />
      {pageUrl && (
        <div className="-ml-1.5 mt-1.5 flex items-center gap-0.5" data-testid="comment-actions">
          <CopyCommentLink url={confluenceCommentUrl(pageUrl, c.id)} />
        </div>
      )}
    </CommentFrame>
  );
}
