import { SearchableSelect } from "../../components/ui/SearchableSelect";
import { Icon } from "../../components/ui/Icon";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useSensor, useSensors, useDroppable, closestCenter } from "@dnd-kit/core";
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { EmptyState, ErrorDisplay, LoadingSpinner } from "../../components/ui/Feedback";
import { DraggableCard } from "./BoardCard";
import type { BoardViewProps } from "./BoardView";
import { CATEGORY_COLORS, CATEGORY_LABELS, CATEGORY_ORDER } from "./constants";
import type { SwimlaneSetting } from "./constants";
import { API, CACHE_LIST } from "../../lib/api";
import { offlineFetch } from "../../lib/offline";
import { usePersistentState } from "../../lib/storage";
import type { Issue, IssueDetail, StatusCategory } from "../../types";

export function DroppableColumn({
  category,
  issues,
  swimlane,
  onSelectIssue,
  onMoveToCategory,
}: {
  category: StatusCategory;
  issues: Issue[];
  swimlane: SwimlaneSetting;
  onSelectIssue?: (key: string) => void;
  onMoveToCategory?: (issueKey: string, targetCategory: StatusCategory) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `column-${category}`,
    data: { category },
  });

  const renderCards = (cardIssues: Issue[]) =>
    cardIssues.map((issue) => (
      <DraggableCard key={issue.key} issue={issue} onSelect={onSelectIssue} onMoveToCategory={onMoveToCategory} />
    ));

  const renderSwimlanes = () => {
    if (swimlane === "none") return renderCards(issues);

    const groups = new Map<string, Issue[]>();
    for (const issue of issues) {
      const key =
        swimlane === "assignee"
          ? issue.assignee?.displayName || "Unassigned"
          : issue.priority?.name || "None";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(issue);
    }

    // Sort groups
    const sortedKeys = [...groups.keys()].sort((a, b) => {
      if (swimlane === "assignee") {
        if (a === "Unassigned") return 1;
        if (b === "Unassigned") return -1;
        return a.localeCompare(b);
      }
      // Priority order
      const order = ["Highest", "High", "Medium", "Low", "Lowest", "None"];
      return order.indexOf(a) - order.indexOf(b);
    });

    return sortedKeys.map((key) => (
      <SwimlaneGroup key={key} label={key} issues={groups.get(key)!} onSelectIssue={onSelectIssue} onMoveToCategory={onMoveToCategory} />
    ));
  };

  return (
    <div
      ref={setNodeRef}
      className={`flex min-w-[280px] flex-1 flex-col rounded-lg bg-zinc-950/50 ${
        isOver ? "ring-2 ring-blue-500/30 bg-blue-950/20" : ""
      }`}
      data-testid={`board-column-${category}`}
    >
      <div className="flex items-center gap-2 px-3 py-2.5">
        <span className={`h-2 w-2 shrink-0 rounded-full ${CATEGORY_COLORS[category]}`} aria-hidden="true" />
        <h3 className="truncate text-xs font-semibold uppercase tracking-wide text-zinc-400">
          {CATEGORY_LABELS[category]}
        </h3>
        <span className="ml-auto text-xs tabular-nums text-zinc-500">
          {issues.length}
        </span>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto px-2 pb-2">
        {renderSwimlanes()}
      </div>
    </div>
  );
}

export function SwimlaneGroup({
  label,
  issues,
  onSelectIssue,
  onMoveToCategory,
}: {
  label: string;
  issues: Issue[];
  onSelectIssue?: (key: string) => void;
  onMoveToCategory?: (issueKey: string, targetCategory: StatusCategory) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="mb-1">
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer"
        aria-expanded={!collapsed}
        aria-label={`Swimlane ${label}`}
      >
        <span className={`transition-transform ${collapsed ? "" : "rotate-90"}`}>▶</span>
        <span className="font-medium">{label}</span>
        <span className="text-zinc-600">({issues.length})</span>
      </button>
      {!collapsed && (
        <div className="mt-1 space-y-2">
          {issues.map((issue) => (
            <DraggableCard key={issue.key} issue={issue} onSelect={onSelectIssue} onMoveToCategory={onMoveToCategory} />
          ))}
        </div>
      )}
    </div>
  );
}

export function CategoryBoardView({
  project,
  filters,
  onIssuesLoaded,
  onSelectIssue,
  isOnline = true,
  queueMutation,
}: BoardViewProps) {
  const queryClient = useQueryClient();
  const [swimlane, setSwimlane] = usePersistentState<SwimlaneSetting>("jira-ui-board-swimlane", "none", (v) =>
    ["none", "assignee", "priority"].includes(v as string));
  const [activeIssue, setActiveIssue] = useState<Issue | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );

  const { data, isLoading, error } = useQuery({
    queryKey: ["issues", project, "updated", "DESC", filters.status, filters.type, filters.assignee, "board"],
    queryFn: async () => {
      const params = new URLSearchParams({ max_results: "200", start_at: "0", sort_by: "updated", sort_order: "DESC" });
      if (project) params.set("project", project);
      if (filters.status) params.set("status", filters.status);
      if (filters.type) params.set("type", filters.type);
      if (filters.assignee) params.set("assignee", filters.assignee);
      const res = await fetch(`${API}/api/issues?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ issues: Issue[]; total: number }>;
    },
    staleTime: CACHE_LIST,
  });

  useEffect(() => {
    if (data?.issues) onIssuesLoaded?.(data.issues);
  }, [data?.issues, onIssuesLoaded]);

  const transitionMutation = useMutation({
    mutationFn: async ({ issueKey, transitionId }: { issueKey: string; transitionId: string }) => {
      const url = `${API}/api/issues/${issueKey}/transition`;
      const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transition_id: transitionId }) };
      const res = queueMutation
        ? await offlineFetch(url, init, queueMutation, isOnline, `Transition ${issueKey}`)
        : await fetch(url, init);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["issues"] });
    },
  });

  const handleDragStart = (event: DragStartEvent) => {
    const issue = event.active.data.current?.issue as Issue | undefined;
    if (issue) setActiveIssue(issue);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setActiveIssue(null);
    const { active, over } = event;
    if (!over) return;

    const issue = active.data.current?.issue as Issue | undefined;
    if (!issue) return;

    const targetColumnId = over.id as string;
    const targetCategory = targetColumnId.replace("column-", "") as StatusCategory;
    const currentCategory = issue.status.category as StatusCategory;

    if (targetCategory === currentCategory) return;

    // Fetch issue detail to get available transitions
    try {
      const res = await fetch(`${API}/api/issues/${issue.key}`);
      if (!res.ok) return;
      const detail = (await res.json()) as IssueDetail;

      // Map target category to likely transition names
      const categoryTransitionNames: Record<StatusCategory, string[]> = {
        new: ["to do", "backlog", "open", "reopen", "reopened"],
        indeterminate: ["in progress", "in review", "start progress", "start", "review"],
        done: ["done", "close", "closed", "resolve", "resolved", "complete"],
      };

      const targetNames = categoryTransitionNames[targetCategory];
      const transition = detail.transitions.find((t) =>
        targetNames.some((name) => t.name.toLowerCase().includes(name)),
      ) || detail.transitions[0]; // Fallback to first available transition

      if (transition) {
        // Optimistic update
        queryClient.setQueryData(
          ["issues", project, "updated", "DESC", filters.status, filters.type, filters.assignee, "board"],
          (old: { issues: Issue[]; total: number } | undefined) => {
            if (!old) return old;
            return {
              ...old,
              issues: old.issues.map((i) =>
                i.key === issue.key
                  ? { ...i, status: { ...i.status, category: targetCategory, name: CATEGORY_LABELS[targetCategory] } }
                  : i,
              ),
            };
          },
        );
        transitionMutation.mutate({ issueKey: issue.key, transitionId: transition.id });
      }
    } catch {
      // Ignore transition errors silently
    }
  };

  const handleMoveToCategory = async (issueKey: string, targetCategory: StatusCategory) => {
    const issueInData = data?.issues.find((i) => i.key === issueKey);
    if (!issueInData) return;
    const currentCategory = issueInData.status.category as StatusCategory;
    if (targetCategory === currentCategory) return;

    try {
      const res = await fetch(`${API}/api/issues/${issueKey}`);
      if (!res.ok) return;
      const detail = (await res.json()) as IssueDetail;

      const categoryTransitionNames: Record<StatusCategory, string[]> = {
        new: ["to do", "backlog", "open", "reopen", "reopened"],
        indeterminate: ["in progress", "in review", "start progress", "start", "review"],
        done: ["done", "close", "closed", "resolve", "resolved", "complete"],
      };

      const targetNames = categoryTransitionNames[targetCategory];
      const transition = detail.transitions.find((t) =>
        targetNames.some((name) => t.name.toLowerCase().includes(name)),
      ) || detail.transitions[0];

      if (transition) {
        queryClient.setQueryData(
          ["issues", project, "updated", "DESC", filters.status, filters.type, filters.assignee, "board"],
          (old: { issues: Issue[]; total: number } | undefined) => {
            if (!old) return old;
            return {
              ...old,
              issues: old.issues.map((i) =>
                i.key === issueKey
                  ? { ...i, status: { ...i.status, category: targetCategory, name: CATEGORY_LABELS[targetCategory] } }
                  : i,
              ),
            };
          },
        );
        transitionMutation.mutate({ issueKey, transitionId: transition.id });
      }
    } catch {
      // Ignore transition errors silently
    }
  };

  if (isLoading) return <LoadingSpinner message="Loading board…" />;
  if (error) return <ErrorDisplay error={error as Error} />;

  const issues = data?.issues || [];
  const totalIssues = data?.total || 0;

  // Warning: Jira API returns max ~200 issues; board may not show everything
  const showLargeProjectWarning = totalIssues > 100;

  if (issues.length === 0) {
    return (
      <EmptyState
        icon="board"
        title="Board is empty"
        description="No issues to display on the board. Create an issue to get started."
      />
    );
  }

  const columns: Record<StatusCategory, Issue[]> = { new: [], indeterminate: [], done: [] };
  for (const issue of issues) {
    const cat = (issue.status?.category || "new") as StatusCategory;
    if (columns[cat]) columns[cat].push(issue);
    else columns.new.push(issue);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="px-4 py-3 sm:px-6">
        {/* Warning banner for large projects */}
        {showLargeProjectWarning && (
          <div className="mb-3 rounded-lg border border-amber-800 bg-amber-950/40 px-4 py-2.5 text-sm text-amber-300 flex items-center gap-2" data-testid="board-large-warning">
            <Icon name="alert" className="h-4 w-4 shrink-0" />
            <span>This project has <strong>{totalIssues} issues</strong> but the board shows up to 200. Use filters to narrow down, or view all issues in the <button onClick={() => window.dispatchEvent(new CustomEvent("navigate-view", { detail: "list" }))} className="text-amber-200 underline hover:text-amber-100 cursor-pointer bg-transparent border-none p-0 text-sm font-medium">List view</button>.</span>
          </div>
        )}
        {/* Board header with swimlane toggle + issue count */}
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <div className="flex items-center gap-2">
          <span className="text-zinc-500">Swimlanes</span>
          <SearchableSelect
            ariaLabel="Swimlane grouping"
            value={swimlane}
            onChange={(v) => setSwimlane(v as SwimlaneSetting)}
            options={[
              { value: "none", label: "None" },
              { value: "assignee", label: "Assignee" },
              { value: "priority", label: "Priority" },
            ]}
            clearable={false}
          />
          </div>
          <span className="ml-auto text-xs text-zinc-500">
            {issues.length}{data?.total && data.total > issues.length ? ` of ${data.total}` : ""} issues
          </span>
          {data?.total && data.total > issues.length && (
            <span className="rounded bg-amber-900/50 border border-amber-700 px-2 py-0.5 text-xs text-amber-300">
              Showing {issues.length} of {data.total} — some issues are not displayed
            </span>
          )}
        </div>

        {/* Columns */}
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6" role="region" aria-label="Kanban board">
          {CATEGORY_ORDER.map((cat) => (
            <DroppableColumn
              key={cat}
              category={cat}
              issues={columns[cat]}
              swimlane={swimlane}
              onSelectIssue={onSelectIssue}
              onMoveToCategory={handleMoveToCategory}
            />
          ))}
        </div>
      </div>

      {/* Drag overlay */}
      <DragOverlay>
        {activeIssue ? (
          <div className="w-[280px]">
            <DraggableCard issue={activeIssue} isDragOverlay />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
