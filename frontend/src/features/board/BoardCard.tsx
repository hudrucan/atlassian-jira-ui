import { useDraggable } from "@dnd-kit/core";
import { OpenInJira } from "../../components/ui/OpenInJira";
import { Icon } from "../../components/ui/Icon";
import { IssueTypeIcon, PriorityIcon } from "../../components/ui/StatusBadge";
import { CATEGORY_ORDER } from "./constants";
import type { Issue, StatusCategory } from "../../types";

export function DraggableCard({
  issue,
  onSelect,
  isDragOverlay,
  onMoveToCategory,
  onMoveLeft,
  onMoveRight,
  showParent = true,
}: {
  issue: Issue;
  onSelect?: (key: string) => void;
  isDragOverlay?: boolean;
  onMoveToCategory?: (issueKey: string, targetCategory: StatusCategory) => void;
  /** Real-board column moves (mobile arrows); used instead of onMoveToCategory. */
  onMoveLeft?: () => void;
  onMoveRight?: () => void;
  showParent?: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: issue.key,
    data: { issue },
  });

  const initials = issue.assignee?.displayName
    ?.split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2) || "";

  return (
    <div
      ref={isDragOverlay ? undefined : setNodeRef}
      {...(isDragOverlay ? {} : { ...listeners, ...attributes })}
      onClick={(e) => {
        if (!isDragging) {
          e.stopPropagation();
          onSelect?.(issue.key);
        }
      }}
      className={`rounded-lg border border-zinc-800 bg-zinc-900 p-3 cursor-grab active:cursor-grabbing transition-all hover:border-zinc-700 ${
        isDragging && !isDragOverlay ? "opacity-30" : ""
      } ${isDragOverlay ? "shadow-xl shadow-black/50 ring-2 ring-blue-500/50" : ""}`}
      role="article"
      aria-label={`Issue ${issue.key}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <span className="font-mono text-xs text-blue-400">{issue.key}</span>
          <OpenInJira path={`/browse/${issue.key}`} className="text-xs ml-1" />
          <p className="mt-0.5 text-sm text-zinc-200 line-clamp-2">{issue.summary}</p>
          {showParent && issue.parent && (
            <span
              className="mt-1.5 inline-block max-w-full truncate rounded bg-purple-500/15 px-1.5 py-0.5 text-[11px] text-purple-300"
              title={`${issue.parent.key} · ${issue.parent.summary}`}
              data-testid="card-parent"
            >
              {issue.parent.summary || issue.parent.key}
            </span>
          )}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <IssueTypeIcon type={issue.type} />
          <span className="truncate text-xs text-zinc-500">{issue.type?.name}</span>
        </div>
        {/* Like Jira's board: priority sits just left of the assignee. */}
        <div className="flex shrink-0 items-center gap-3">
          <PriorityIcon priority={issue.priority?.name} />
          {issue.assignee ? (
            issue.assignee.avatarUrl ? (
              <img
                src={issue.assignee.avatarUrl}
                alt={issue.assignee.displayName}
                title={issue.assignee.displayName}
                className="h-6 w-6 rounded-full"
              />
            ) : (
              <span
                title={issue.assignee.displayName}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-700 text-[10px] font-medium text-zinc-300"
              >
                {initials}
              </span>
            )
          ) : (
            // Placeholder like Jira's, so the priority lines up on every card.
            <span
              title="Unassigned"
              aria-label="Unassigned"
              role="img"
              className="flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-zinc-600 text-zinc-500"
            >
              <Icon name="user" className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
      </div>
      {/* Quick-action arrows for mobile (real board columns) */}
      {!onMoveToCategory && (onMoveLeft || onMoveRight) && !isDragOverlay && (
        <div className="mt-2 flex items-center justify-between sm:hidden" role="group" aria-label={`Move ${issue.key}`}>
          {onMoveLeft ? (
            <button onClick={(e) => { e.stopPropagation(); onMoveLeft(); }} className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors" aria-label={`Move ${issue.key} left`}>←</button>
          ) : <span />}
          {onMoveRight ? (
            <button onClick={(e) => { e.stopPropagation(); onMoveRight(); }} className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors" aria-label={`Move ${issue.key} right`}>→</button>
          ) : <span />}
        </div>
      )}
      {/* Quick-action arrows for mobile */}
      {onMoveToCategory && !isDragOverlay && (
        <div className="mt-2 flex items-center justify-between sm:hidden" role="group" aria-label={`Move ${issue.key}`}>
          {(issue.status?.category as StatusCategory) !== "new" ? (
            <button
              onClick={(e) => { e.stopPropagation(); const idx = CATEGORY_ORDER.indexOf(issue.status.category as StatusCategory); if (idx > 0) onMoveToCategory(issue.key, CATEGORY_ORDER[idx - 1]); }}
              className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors"
              aria-label={`Move ${issue.key} left`}
            >
              ←
            </button>
          ) : <span />}
          {(issue.status?.category as StatusCategory) !== "done" ? (
            <button
              onClick={(e) => { e.stopPropagation(); const idx = CATEGORY_ORDER.indexOf(issue.status.category as StatusCategory); if (idx < CATEGORY_ORDER.length - 1) onMoveToCategory(issue.key, CATEGORY_ORDER[idx + 1]); }}
              className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors"
              aria-label={`Move ${issue.key} right`}
            >
              →
            </button>
          ) : <span />}
        </div>
      )}
    </div>
  );
}
