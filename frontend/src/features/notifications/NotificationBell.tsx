import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/ui/Icon";
import { API } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import { usePersistentState } from "../../lib/storage";
import type { NotificationEvent, NotificationPage } from "../../types";
import { isRead, useReadState } from "./readState";
import { useNotificationStream } from "./stream";

/* ── Notifications bell ──
 * Feed: /api/notifications (Jira activity on issues involving me), paged by time window: the
 * newest page (refreshed when the live stream says so, polled while it is down) covers roughly the last two days; older pages are fetched only when the
 * list is scrolled to them. Unread counts come from what is loaded. Read state is shared by all
 * devices through the backend (see readState.ts).
 */

export const POLL_MS = 60_000;
const DAY_MS = 86_400_000;

/** One page of the feed (shared by the bell and Home's "Needs you"). */
export async function fetchNotificationPage({ pageParam }: { pageParam: string }): Promise<NotificationPage> {
  const url = `${API}/api/notifications?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

export function describe(e: NotificationEvent): string {
  switch (e.type) {
    case "mention": return "mentioned you";
    case "reply": return "replied to your comment";
    case "comment": return "commented";
    case "assigned": return "assigned this to you";
    case "created": return "created this issue";
    case "page": return "edited a page you follow";
    case "status": {
      const s = e.changes?.find((c) => c.field === "Status");
      return s ? `moved it to ${s.to ?? "—"}` : "changed the status";
    }
    case "attachment": {
      const a = e.changes?.find((c) => c.field === "Attachment" && c.to);
      return a ? `attached ${a.to}` : "added an attachment";
    }
    default: {
      const fields = [...new Set((e.changes ?? []).map((c) => c.field))];
      return fields.length ? `updated ${fields.slice(0, 3).join(", ")}${fields.length > 3 ? "…" : ""}` : "updated this issue";
    }
  }
}

/** Avatar with an initial fallback (some avatars, e.g. app/bot accounts, don't load). */
export function ActorAvatar({ name, url }: { name?: string; url?: string }) {
  const [broken, setBroken] = useState(false);
  if (url && !broken) {
    return <img src={url} alt="" onError={() => setBroken(true)} className="mt-0.5 h-7 w-7 shrink-0 rounded-full bg-zinc-800" />;
  }
  return (
    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-xs font-medium text-zinc-200" aria-hidden="true">
      {(name || "?").charAt(0).toUpperCase()}
    </span>
  );
}

function groupLabel(epochMs: number, now: number): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  if (epochMs >= today) return "Today";
  if (epochMs >= today - DAY_MS) return "Yesterday";
  if (epochMs >= today - 6 * DAY_MS) return "This week";
  return "Older";
}

export function NotificationBell({ onOpen, onOpenPage }: {
  onOpen: (issueKey: string, commentId?: string) => void;
  /** A Confluence notification: open the page in the reader. */
  onOpenPage: (pageId: string, commentId?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = usePersistentState<"direct" | "all">("jira-ui-notifications-tab", "direct", (v) => v === "direct" || v === "all");
  const [unreadOnly, setUnreadOnly] = usePersistentState("jira-ui-notifications-unread-only", false, (v) => typeof v === "boolean");
  const { read, markRead, markAllRead: markAllReadBefore } = useReadState();
  // Live updates from the backend; poll only while the stream is down.
  const live = useNotificationStream();
  const rootRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const query = useInfiniteQuery({
    queryKey: ["notifications"],
    queryFn: fetchNotificationPage,
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor || undefined,
    staleTime: POLL_MS / 2,
    refetchInterval: live ? false : POLL_MS,
  });

  const pages = query.data?.pages ?? [];
  const events = pages.flatMap((p) => p.events);
  const unreadDirect = events.filter((e) => e.direct && !isRead(e, read)).length;
  const unreadOther = events.filter((e) => !e.direct && !isRead(e, read)).length;
  const now = Date.now();

  const visible = useMemo(
    () => events.filter((e) => (tab === "all" || e.direct) && (!unreadOnly || !isRead(e, read))),
    [events, tab, unreadOnly, read],
  );

  // Unread count in the tab title, so it shows while the tab is in the background.
  useEffect(() => {
    const base = "Taskara";
    document.title = unreadDirect > 0 ? `(${unreadDirect}) ${base}` : base;
  }, [unreadDirect]);

  // Close on outside click / Escape (Escape must not also close an open issue panel).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  // Lazy load: fetch the next page when the end of the list scrolls into view.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!open || !el || !hasNextPage || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((x) => x.isIntersecting) && !isFetchingNextPage) fetchNextPage();
    }, { root: el.closest("[data-scroll-root]"), rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [open, hasNextPage, isFetchingNextPage, fetchNextPage, visible.length]);

  // Everything up to now is read — including older pages that were never scrolled to.
  const markAllRead = () => markAllReadBefore(Math.max(Date.now(), ...events.map((e) => e.epochMs)));

  const openEvent = (e: NotificationEvent) => {
    markRead(e.id);
    setOpen(false);
    if (e.page) onOpenPage(e.page.id, e.commentId);
    else if (e.issue) onOpen(e.issue.key, e.commentId);
  };

  let lastGroup = "";
  const badge = unreadDirect > 99 ? "99+" : String(unreadDirect);

  return (
    <div className="relative" ref={rootRef}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative flex h-[30px] shrink-0 items-center rounded-md border border-zinc-700 bg-zinc-900 px-2 text-zinc-500 transition-colors hover:border-zinc-600 hover:text-zinc-300 cursor-pointer"
        aria-label={unreadDirect ? `Notifications, ${unreadDirect} unread` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Notifications"
      >
        <Icon name="bell" className="h-4 w-4" />
        {unreadDirect > 0 ? (
          <span className="absolute -right-1.5 -top-1.5 min-w-4 rounded-full bg-blue-600 px-1 text-center text-[10px] font-semibold leading-4 text-white" data-testid="notifications-badge">
            {badge}
          </span>
        ) : unreadOther > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-blue-500" data-testid="notifications-dot" aria-hidden="true" />
        ) : null}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="fixed inset-x-4 top-16 z-50 flex max-h-[75vh] flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[26rem]"
        >
          <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
            <h2 className="mr-auto text-sm font-semibold text-zinc-200">Notifications</h2>
            <label className="flex items-center gap-1.5 text-xs text-zinc-400 cursor-pointer">
              <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} className="accent-blue-600" />
              Unread only
            </label>
            <button
              onClick={markAllRead}
              disabled={unreadDirect + unreadOther === 0}
              className="rounded px-1.5 py-0.5 text-xs text-blue-400 hover:bg-zinc-800 disabled:text-zinc-600 disabled:hover:bg-transparent cursor-pointer"
            >
              Mark all read
            </button>
          </div>
          <div className="flex gap-1 border-b border-zinc-800 px-3 py-1.5 text-xs" role="tablist" aria-label="Notification filter">
            {(["direct", "all"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${tab === t ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"}`}
              >
                {t === "direct" ? `Direct${unreadDirect ? ` (${badge})` : ""}` : "All"}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto" data-scroll-root>
            {query.isLoading && <p className="px-4 py-6 text-center text-sm text-zinc-500">Loading…</p>}
            {query.isError && (
              <p className="px-4 py-6 text-center text-sm text-red-400">
                Couldn't load notifications.{" "}
                <button onClick={() => query.refetch()} className="underline cursor-pointer">Retry</button>
              </p>
            )}
            {query.isSuccess && visible.length === 0 && !hasNextPage && (
              <p className="px-4 py-8 text-center text-sm text-zinc-500" data-testid="notifications-empty">
                {unreadOnly ? "You're all caught up." : "Nothing in the last 14 days."}
              </p>
            )}
            <ul>
              {visible.map((e) => {
                const group = groupLabel(e.epochMs, now);
                const header = group !== lastGroup ? group : null;
                lastGroup = group;
                const unread = !isRead(e, read);
                return (
                  <li key={e.id}>
                    {header && <div className="bg-zinc-900/95 px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{header}</div>}
                    <button
                      onClick={() => openEvent(e)}
                      className={`flex w-full gap-3 px-3 py-2.5 text-left transition-colors hover:bg-zinc-800 cursor-pointer ${unread ? "bg-blue-950/20" : ""}`}
                      data-testid="notification-item"
                      data-unread={unread || undefined}
                    >
                      <ActorAvatar name={e.actor?.displayName} url={e.actor?.avatarUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-zinc-300">
                          <span className="font-medium text-zinc-100">{e.actor?.displayName || "Someone"}</span> {describe(e)}
                        </span>
                        <span className="block truncate text-xs text-zinc-500">
                          {e.page ? (
                            <>
                              <Icon name="file-text" className="mr-1 inline h-3.5 w-3.5 -mt-0.5 text-blue-400" />
                              <span className="text-blue-400">Confluence</span> · {e.page.title}
                            </>
                          ) : e.issue ? (
                            <><span className="font-mono text-blue-400">{e.issue.key}</span> · {e.issue.summary}</>
                          ) : null}
                        </span>
                        {e.excerpt && (
                          <span className="mt-1 line-clamp-2 border-l-2 border-zinc-700 pl-2 text-xs text-zinc-400">{e.excerpt}</span>
                        )}
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1.5">
                        <span className="text-[11px] text-zinc-500" title={new Date(e.epochMs).toLocaleString()}>{timeAgo(e.epochMs, now)}</span>
                        {unread && <span className="h-2 w-2 rounded-full bg-blue-500" aria-label="Unread" />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {query.isSuccess && !hasNextPage && visible.length > 0 && (
              <p className="flex items-center gap-2 px-3 py-4 text-[11px] text-zinc-500" data-testid="notifications-end">
                <span className="h-px flex-1 bg-zinc-800" />
                That's everything from the last 14 days
                <span className="h-px flex-1 bg-zinc-800" />
              </p>
            )}
            {hasNextPage && (
              <div ref={sentinelRef} className="px-3 py-3 text-center">
                <button
                  onClick={() => fetchNextPage()}
                  disabled={isFetchingNextPage}
                  className="text-xs text-zinc-400 hover:text-zinc-200 disabled:opacity-50 cursor-pointer"
                >
                  {isFetchingNextPage ? "Loading…" : "Load more"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
