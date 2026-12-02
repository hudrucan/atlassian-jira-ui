import { useEffect, useState } from "react";
import { AdfRenderer } from "../editor/AdfRenderer";
import { Collapsible } from "../ui/Collapsible";
import { Icon } from "../ui/Icon";
import { RelativeTime } from "../ui/RelativeTime";
import type { AdfNode } from "../../types";

/* ── Comment threads shared by Jira issues and Confluence pages ──
 * No frames (like Jira): avatar in its own column from sm, where the thread line starts and ends;
 * replies hang off that line and fold to the newest few; long bodies fold behind "Show more".
 */

type Author = { displayName?: string; avatarUrl?: string } | null | undefined;

/** Replies shown under a thread before "Show N more replies" (the newest ones, like Jira). */
export const VISIBLE_REPLIES = 2;
/** Comments taller than this (plus a little slack) fold behind "Show more". */
export const COMMENT_CLAMP = 240;
/** Indent of a thread's replies: centres the line on the root comment's avatar. */
export const REPLIES_CLASS = "ml-3 mt-2 sm:ml-[22px]";

/** The icon buttons under a comment (reply, edit, copy link…): room to tap, quiet until hovered. */
export const COMMENT_ICON_BUTTON = "inline-flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer";

/** Copies the comment's link on Jira or Confluence itself (opens there scrolled to it), so it works for anyone. */
export function CopyCommentLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // No clipboard API (e.g. not a secure context): the old way.
      const field = document.createElement("textarea");
      field.value = url;
      document.body.appendChild(field);
      field.select();
      document.execCommand("copy");
      field.remove();
    }
    setCopied(true);
  };
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button onClick={copy} className={`${COMMENT_ICON_BUTTON} ${copied ? "!text-green-400" : ""}`} aria-label={copied ? "Link copied" : "Copy link to comment"} title={copied ? "Copied" : "Copy link to comment"}>
      <Icon name={copied ? "check" : "link"} className="h-4 w-4" />
    </button>
  );
}

export function CommentAvatar({ user, className }: { user: Author; className: string }) {
  if (user?.avatarUrl) return <img src={user.avatarUrl} alt="" className={`${className} shrink-0 rounded-full`} />;
  return (
    <span className={`${className} flex shrink-0 items-center justify-center rounded-full bg-zinc-700 text-[10px] font-medium text-zinc-200`} aria-hidden="true">
      {(user?.displayName || "?").slice(0, 1).toUpperCase()}
    </span>
  );
}

/** One comment: avatar, author line (name, relative time, any `badges`), then `children`. */
export function CommentFrame({ domId, author, created, badges, highlighted = false, reply = false, testId = "comment", children }: {
  domId: string;
  author: Author;
  created: string | null | undefined;
  badges?: React.ReactNode;
  highlighted?: boolean;
  reply?: boolean;
  testId?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      id={domId}
      className={`flex scroll-mt-4 gap-2.5 rounded-lg p-1.5 transition-colors duration-700 ${highlighted ? "bg-blue-500/10 ring-2 ring-blue-500/30" : ""}`}
      data-testid={testId}
      data-highlighted={highlighted || undefined}
      data-reply={reply || undefined}
    >
      <CommentAvatar user={author} className={`hidden sm:flex ${reply ? "h-6 w-6" : "h-8 w-8"}`} />
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          {/* Phones: the avatar sits in the header so the column doesn't eat the width. */}
          {author?.avatarUrl && <img src={author.avatarUrl} alt="" className="h-5 w-5 rounded-full sm:hidden" />}
          <span className="font-medium text-zinc-200">{author?.displayName || "Unknown"}</span>
          <RelativeTime iso={created} className="text-zinc-500" />
          {badges}
        </div>
        {children}
      </div>
    </div>
  );
}

/** A comment's body; long ones fold (the comment a notification points to opens). */
export function CommentBody({ adf, open = false }: { adf: AdfNode | null | undefined; open?: boolean }) {
  if (!adf) return <p className="text-sm italic text-zinc-600">(empty)</p>;
  return (
    <Collapsible maxHeight={COMMENT_CLAMP} slack={80} fadeClass="mask" open={open} testId="comment-collapsible">
      <div className="text-sm"><AdfRenderer node={adf} /></div>
    </Collapsible>
  );
}

/** One row hanging off the thread line: a curve into it, and the line continuing unless it's the last. */
export function ThreadRow({ last, children, testId }: { last: boolean; children: React.ReactNode; testId?: string }) {
  return (
    <li className={`relative pl-4 sm:pl-6 ${last ? "" : "pb-2"}`} data-testid={testId}>
      {!last && <span className="absolute left-0 top-0 bottom-0 border-l-2 border-zinc-800" aria-hidden="true" />}
      <span className="absolute left-0 top-0 h-[18px] w-3 rounded-bl-xl border-b-2 border-l-2 border-zinc-800 sm:w-5" aria-hidden="true" />
      {children}
    </li>
  );
}

/** "Show N more replies" at the top of a folded thread. */
export function ShowMoreReplies({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <li className="relative pl-4 pb-2 sm:pl-6">
      <span className="absolute left-0 top-0 bottom-0 border-l-2 border-zinc-800" aria-hidden="true" />
      <button onClick={onClick} className="inline-flex items-center gap-1 py-1 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer" data-testid="show-more-replies">
        Show {count} more {count === 1 ? "reply" : "replies"}
        <Icon name="chevron-down" className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

/** Which replies to show: the newest `VISIBLE_REPLIES`, or all when expanded or one of the hidden ones is in focus. */
export function visibleReplies<T extends { id: string }>(replies: T[], expanded: boolean, focusId?: string | null) {
  const hidden = Math.max(0, replies.length - VISIBLE_REPLIES);
  const showAll = expanded || (!!focusId && replies.slice(0, hidden).some((r) => r.id === focusId));
  return { shown: showAll ? replies : replies.slice(hidden), hiddenCount: showAll ? 0 : hidden };
}
