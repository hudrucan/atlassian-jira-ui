import { Icon } from "../../components/ui/Icon";
import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AdfRenderer } from "../../components/editor/AdfRenderer";
import { RichTextEditor } from "../../components/editor/RichTextEditor";
import { adfIsBlank, adfIsEditable } from "../../components/editor/adf";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { API, CACHE_DETAIL, CACHE_STATIC, sendJson } from "../../lib/api";
import { useJiraHost } from "../../lib/jira";
import type { AdfNode, CommentPage, IssueComment, JiraUser } from "../../types";

/* ── Comments ── */

export const COMMENT_PAGE_SIZE = 50;

export function CommentCard({
  comment: c,
  issueKey,
  host,
  mine,
  orphanReply,
  editing,
  saving,
  onEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  onReply,
  highlighted = false,
}: {
  comment: IssueComment;
  issueKey: string;
  host: string;
  mine: boolean;
  orphanReply: boolean;
  editing: boolean;
  saving: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (adf: AdfNode) => void;
  onDelete: () => void;
  onReply: () => void;
  highlighted?: boolean;
}) {
  const editable = adfIsEditable(c.bodyAdf);
  const edited = !!c.updated && !!c.created && c.updated !== c.created;
  const action = "text-zinc-500 hover:text-zinc-200 cursor-pointer";

  return (
    <div
      id={`comment-${c.id}`}
      className={`scroll-mt-4 rounded-lg border bg-zinc-900/50 p-3 transition-colors duration-700 ${highlighted ? "border-blue-500 ring-2 ring-blue-500/30" : "border-zinc-800"}`}
      data-testid="comment"
      data-highlighted={highlighted || undefined}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        {c.author?.avatarUrl && <img src={c.author.avatarUrl} alt="" className="h-5 w-5 rounded-full" />}
        <span className="font-medium text-zinc-200">{c.author?.displayName || "Unknown"}</span>
        <span className="text-zinc-500" title={c.created || ""}>{c.created ? new Date(c.created).toLocaleString() : ""}</span>
        {edited && <span className="text-zinc-600" title={`Edited ${new Date(c.updated!).toLocaleString()}`}>(edited)</span>}
        {orphanReply && <span className="text-zinc-600" title="The comment it replies to is further down — load older comments">↳ reply</span>}
        {c.visibility?.value && <span className="rounded bg-amber-500/15 px-1.5 text-amber-300" title="Restricted visibility"><Icon name="lock" className="inline h-3 w-3 -mt-0.5" /> {c.visibility.value}</span>}
        {c.jsdPublic === false && <span className="rounded bg-amber-500/15 px-1.5 text-amber-300">Internal</span>}
        {!editing && (
          <span className="ml-auto flex items-center gap-3">
            <button onClick={onReply} className={action} aria-label="Reply to comment">Reply</button>
            {mine && (editable ? (
              <button onClick={onEdit} className={action} aria-label="Edit comment">Edit</button>
            ) : host ? (
              <a
                href={`${host}/browse/${issueKey}?focusedCommentId=${c.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-zinc-500 hover:text-blue-400"
                title="Uses text colour or sub/superscript formatting this editor can't preserve"
              >
                Edit in Jira ↗
              </a>
            ) : null)}
            {mine && <button onClick={onDelete} className="text-zinc-500 hover:text-red-400 cursor-pointer" aria-label="Delete comment">Delete</button>}
          </span>
        )}
      </div>
      {editing ? (
        <RichTextEditor
          initialAdf={c.bodyAdf}
          placeholder="Edit comment…"
          saving={saving}
          autoFocus
          issueKey={issueKey}
          onSave={(adf) => { if (!adfIsBlank(adf)) onSaveEdit(adf); }}
          onCancel={onCancelEdit}
        />
      ) : c.bodyAdf ? (
        <div className="text-sm"><AdfRenderer node={c.bodyAdf} /></div>
      ) : null}
    </div>
  );
}

export function CommentsSection({ issueKey, commentCount, focusComment }: { issueKey: string; commentCount?: number; focusComment?: { id: string; nonce: number } | null }) {
  const queryClient = useQueryClient();
  const host = useJiraHost();
  const [composing, setComposing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // threadId = root shown on screen; parentId = what Jira gets (always the thread root).
  const [replyTo, setReplyTo] = useState<{ threadId: string; parentId: string; initial: AdfNode | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const { data: me } = useQuery({
    queryKey: ["myself"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/myself`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraUser>;
    },
    staleTime: CACHE_STATIC,
  });

  const commentsQuery = useInfiniteQuery({
    queryKey: ["comments", issueKey],
    queryFn: async ({ pageParam }) => {
      const res = await fetch(`${API}/api/issues/${issueKey}/comments?start_at=${pageParam}&max_results=${COMMENT_PAGE_SIZE}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<CommentPage>;
    },
    initialPageParam: 0,
    getNextPageParam: (last) => {
      const loaded = last.comments?.length ?? 0;
      const next = (last.startAt ?? 0) + loaded;
      return loaded > 0 && next < last.total ? next : undefined;
    },
    enabled: !!issueKey,
    staleTime: CACHE_DETAIL,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["comments", issueKey] });
    queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
  };

  const addMutation = useMutation({
    mutationFn: ({ adf, parentId }: { adf: AdfNode; parentId?: string }) =>
      sendJson(`${API}/api/issues/${issueKey}/comments`, "POST", parentId ? { body_adf: adf, parent_id: parentId } : { body_adf: adf }),
    onSuccess: (data: { threaded?: boolean }, vars) => {
      setComposing(false);
      setReplyTo(null);
      setNotice(
        vars.parentId && data?.threaded === false
          ? "Jira saved your reply as a regular comment (it didn't accept the thread link)."
          : null,
      );
      refresh();
    },
  });
  const editMutation = useMutation({
    mutationFn: ({ id, adf }: { id: string; adf: AdfNode }) =>
      sendJson(`${API}/api/issues/${issueKey}/comments/${id}`, "PUT", { body_adf: adf }),
    onSuccess: () => { setEditingId(null); refresh(); },
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => sendJson(`${API}/api/issues/${issueKey}/comments/${id}`, "DELETE"),
    onSuccess: () => { setConfirmDeleteId(null); refresh(); },
  });

  // Escape while the delete dialog is open must only close the dialog, not the whole issue panel.
  useEffect(() => {
    if (!confirmDeleteId) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        setConfirmDeleteId(null);
      }
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [confirmDeleteId]);

  const pages = commentsQuery.data?.pages ?? [];
  const comments = pages.flatMap((p) => p.comments ?? []);

  // Opened from a notification: load older pages until the comment is there, then scroll to it
  // and highlight it for a moment.
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const handledNonce = useRef<number | null>(null);
  const focusLoaded = !!focusComment && comments.some((c) => c.id === focusComment.id);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = commentsQuery;
  useEffect(() => {
    if (!focusComment || handledNonce.current === focusComment.nonce) return;
    if (!focusLoaded) {
      if (hasNextPage && !isFetchingNextPage) fetchNextPage();
      return;
    }
    handledNonce.current = focusComment.nonce;
    setHighlightId(focusComment.id);
    requestAnimationFrame(() => document.getElementById(`comment-${focusComment.id}`)?.scrollIntoView?.({ behavior: "smooth", block: "center" }));
  }, [focusComment, focusLoaded, hasNextPage, isFetchingNextPage, fetchNextPage]);
  useEffect(() => {
    if (!highlightId) return;
    const t = setTimeout(() => setHighlightId(null), 2500);
    return () => clearTimeout(t);
  }, [highlightId]);
  const total = pages[0]?.total ?? commentCount ?? 0;
  const mutationError = (addMutation.error || editMutation.error || deleteMutation.error) as Error | null;

  // Jira threads one level deep: replies point at their root. Roots keep the list order (newest
  // first); replies read top-down like Jira (oldest first). A reply whose root isn't loaded yet
  // (older page) is shown on its own until "Load older comments" brings the root in.
  const loadedIds = new Set(comments.map((c) => c.id));
  const repliesByRoot = new Map<string, IssueComment[]>();
  const roots: IssueComment[] = [];
  for (const c of comments) {
    if (c.parentId && loadedIds.has(c.parentId)) {
      repliesByRoot.set(c.parentId, [...(repliesByRoot.get(c.parentId) ?? []), c]);
    } else {
      roots.push(c);
    }
  }
  for (const list of repliesByRoot.values()) {
    list.sort((a, b) => (a.created ?? "").localeCompare(b.created ?? ""));
  }

  const startReply = (threadId: string, target: IssueComment) => {
    addMutation.reset();
    setNotice(null);
    const mention: AdfNode[] =
      target.author && target.author.accountId !== me?.accountId
        ? [{ type: "mention", attrs: { id: target.author.accountId, text: `@${target.author.displayName}` } }, { type: "text", text: " " }]
        : [];
    setReplyTo({
      threadId,
      parentId: target.parentId ?? target.id,
      initial: mention.length ? { type: "doc", version: 1, content: [{ type: "paragraph", content: mention }] } : null,
    });
  };

  const renderCard = (c: IssueComment, threadId: string, orphanReply = false) => (
    <CommentCard
      key={c.id}
      comment={c}
      issueKey={issueKey}
      host={host}
      mine={!!me?.accountId && c.author?.accountId === me.accountId}
      orphanReply={orphanReply}
      editing={editingId === c.id}
      saving={editMutation.isPending}
      onEdit={() => { editMutation.reset(); setEditingId(c.id); }}
      onCancelEdit={() => setEditingId(null)}
      onSaveEdit={(adf) => editMutation.mutate({ id: c.id, adf })}
      onDelete={() => setConfirmDeleteId(c.id)}
      onReply={() => startReply(threadId, c)}
      highlighted={highlightId === c.id}
    />
  );

  return (
    <div id={`comments-${issueKey}`} className="scroll-mt-4" data-testid="comments-section">
      <label className="block text-xs text-zinc-500 mb-2">Comments ({total})</label>

      {/* Composer */}
      {composing ? (
        <div className="mb-4">
          <RichTextEditor
            initialAdf={null}
            placeholder="Add a comment…"
            saveLabel="Comment"
            saving={addMutation.isPending && !replyTo}
            autoFocus
            issueKey={issueKey}
            onSave={(adf) => { if (!adfIsBlank(adf)) addMutation.mutate({ adf }); }}
            onCancel={() => { setComposing(false); addMutation.reset(); }}
          />
        </div>
      ) : (
        <button
          onClick={() => setComposing(true)}
          className="mb-4 w-full rounded-lg border border-dashed border-zinc-700 bg-zinc-900/30 p-3 text-left text-sm text-zinc-500 hover:border-zinc-600 hover:text-zinc-400 transition-colors cursor-pointer"
          data-testid="add-comment"
        >
          Add a comment…
        </button>
      )}

      {mutationError && <p className="mb-2 text-xs text-red-400" role="alert">{mutationError.message}</p>}
      {notice && <p className="mb-2 text-xs text-amber-300" role="status">{notice}</p>}

      {commentsQuery.isLoading && <p className="text-xs text-zinc-500">Loading comments…</p>}
      {commentsQuery.isError && (
        <p className="text-xs text-red-400">
          Couldn't load comments.{" "}
          <button onClick={() => commentsQuery.refetch()} className="underline cursor-pointer">Retry</button>
        </p>
      )}
      {commentsQuery.isSuccess && comments.length === 0 && (
        <p className="text-xs text-zinc-500" data-testid="no-comments">No comments yet.</p>
      )}

      <ul className="space-y-3">
        {roots.map((root) => {
          const replies = repliesByRoot.get(root.id) ?? [];
          const replying = replyTo?.threadId === root.id;
          return (
            <li key={root.id} data-testid="comment-thread">
              {renderCard(root, root.id, !!root.parentId)}
              {(replies.length > 0 || replying) && (
                <ul className="mt-2 ml-4 sm:ml-8 space-y-2 border-l-2 border-zinc-800 pl-3" data-testid="comment-replies">
                  {replies.map((r) => renderCard(r, root.id))}
                  {replying && (
                    <li data-testid="reply-composer">
                      <RichTextEditor
                        key={`${replyTo.parentId}-${replyTo.initial ? "m" : "e"}`}
                        initialAdf={replyTo.initial}
                        placeholder="Write a reply…"
                        saveLabel="Reply"
                        saving={addMutation.isPending}
                        autoFocus
                        issueKey={issueKey}
                        onSave={(adf) => { if (!adfIsBlank(adf)) addMutation.mutate({ adf, parentId: replyTo.parentId }); }}
                        onCancel={() => { setReplyTo(null); addMutation.reset(); }}
                      />
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {commentsQuery.hasNextPage && (
        <button
          onClick={() => commentsQuery.fetchNextPage()}
          disabled={commentsQuery.isFetchingNextPage}
          className="mt-3 rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200 disabled:opacity-50 cursor-pointer"
        >
          {commentsQuery.isFetchingNextPage ? "Loading…" : `Load older comments (${total - comments.length} more)`}
        </button>
      )}

      {confirmDeleteId && (
        <ConfirmDialog
          title="Delete comment"
          message="Delete this comment? This can't be undone."
          confirmLabel="Delete"
          confirmColor="bg-red-600 hover:bg-red-500"
          isPending={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate(confirmDeleteId)}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}
    </div>
  );
}
