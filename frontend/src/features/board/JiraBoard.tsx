import { SearchableSelect } from "../../components/ui/SearchableSelect";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useSensor, useSensors, useDroppable, closestCenter } from "@dnd-kit/core";
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ErrorDisplay, LoadingSpinner } from "../../components/ui/Feedback";
import { OpenInJira } from "../../components/ui/OpenInJira";
import { DraggableCard } from "./BoardCard";
import type { BoardViewProps, JiraBoardSummary } from "./BoardView";
import { CATEGORY_COLORS } from "./constants";
import { API, CACHE_LIST, sendJson } from "../../lib/api";
import { usePersistentState } from "../../lib/storage";
import type { Issue, IssueDetail, RelatedIssue } from "../../types";
import { epicChipClass } from "../../components/ui/EpicChip";

/* ── List View ── */

/* ── Real Jira board (team's own columns) ── */

export interface BoardColumnConfig { name: string; statusIds: string[]; isBacklog: boolean }

export interface BoardIssuesResponse {
  board: { id: number; name: string; type: string };
  columns: BoardColumnConfig[];
  hasBacklog: boolean;
  doneDays: number;
  issues: Issue[];
  total: number;
  truncated: boolean;
}

export type JiraSwimlane = "none" | "epic" | "assignee" | "priority";

export const JIRA_SWIMLANES: JiraSwimlane[] = ["none", "epic", "assignee", "priority"];

export const PRIORITY_ORDER = ["Highest", "High", "Medium", "Low", "Lowest"];

export interface Lane { key: string; label: string; parent?: RelatedIssue; issues: Issue[] }

export function groupIntoLanes(issues: Issue[], swimlane: JiraSwimlane): Lane[] {
  if (swimlane === "none") return [{ key: "all", label: "", issues }];
  const lanes = new Map<string, Lane>();
  for (const issue of issues) {
    let key: string, label: string, parent: RelatedIssue | undefined;
    if (swimlane === "epic") {
      parent = issue.parent ?? undefined;
      key = parent?.key ?? "~none";
      label = parent ? parent.summary || parent.key : "No epic / parent";
    } else if (swimlane === "assignee") {
      key = issue.assignee?.accountId ?? "~none";
      label = issue.assignee?.displayName ?? "Unassigned";
    } else {
      label = issue.priority?.name || "No priority";
      key = label;
    }
    if (!lanes.has(key)) lanes.set(key, { key, label, parent, issues: [] });
    lanes.get(key)!.issues.push(issue);
  }
  const rank = (l: Lane) => (swimlane === "priority" ? (PRIORITY_ORDER.indexOf(l.label) + 1 || 99) : 0);
  return [...lanes.values()].sort((a, b) => {
    if (a.key.startsWith("~")) return 1; // "No epic" / "Unassigned" last
    if (b.key.startsWith("~")) return -1;
    return rank(a) - rank(b) || a.label.localeCompare(b.label);
  });
}

/** Column header dot: first = to do, last = done, others = in progress. */
export function columnTone(index: number, count: number): string {
  if (index === count - 1) return CATEGORY_COLORS.done;
  return index === 0 ? CATEGORY_COLORS.new : CATEGORY_COLORS.indeterminate;
}

export function BoardCell({ id, colIndex, children }: { id: string; colIndex: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id, data: { colIndex } });
  return (
    <div
      ref={setNodeRef}
      // No horizontal padding: cards line up with the column header above.
      className={`min-h-16 space-y-2 rounded-lg bg-zinc-950/50 py-2 transition-colors ${isOver ? "ring-2 ring-blue-500/30 bg-blue-950/20" : ""}`}
      data-testid="board-cell"
    >
      {children}
    </div>
  );
}

export function JiraBoardView({ project, filters, onIssuesLoaded, onSelectIssue, boards }: BoardViewProps & { boards: JiraBoardSummary[] }) {
  const queryClient = useQueryClient();
  const [boardByProject, setBoardByProject] = usePersistentState<Record<string, number>>(
    "jira-ui-board-by-project", {}, (v) => !!v && typeof v === "object" && !Array.isArray(v));
  const [swimlane, setSwimlane] = usePersistentState<JiraSwimlane>("jira-ui-jira-board-swimlane", "none", (v) =>
    JIRA_SWIMLANES.includes(v as JiraSwimlane));
  const [showBacklog, setShowBacklog] = usePersistentState("jira-ui-board-show-backlog", false, (v) => typeof v === "boolean");
  const [collapsedLanes, setCollapsedLanes] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [activeIssue, setActiveIssue] = useState<Issue | null>(null);

  const boardId = boards.some((b) => b.id === boardByProject[project]) ? boardByProject[project] : boards[0].id;
  const queryKey = ["board-issues", boardId, filters.status, filters.type, filters.assignee, showBacklog];

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );

  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters.status) params.set("status", filters.status);
      if (filters.type) params.set("type", filters.type);
      if (filters.assignee) params.set("assignee", filters.assignee);
      if (showBacklog) params.set("include_backlog", "true");
      const res = await fetch(`${API}/api/boards/${boardId}/issues?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<BoardIssuesResponse>;
    },
    staleTime: CACHE_LIST,
  });

  useEffect(() => {
    if (data?.issues) onIssuesLoaded?.(data.issues);
  }, [data?.issues, onIssuesLoaded]);

  const transitionMutation = useMutation({
    mutationFn: ({ issueKey, transitionId }: { issueKey: string; transitionId: string }) =>
      sendJson(`${API}/api/issues/${issueKey}/transition`, "POST", { transition_id: transitionId }),
    onError: (_e, vars) => setNotice(`Jira rejected moving ${vars.issueKey} — this transition may need extra fields. Open it in Jira to move it.`),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["board-issues"] });
      queryClient.invalidateQueries({ queryKey: ["issues"] });
    },
  });

  const columns = data?.columns ?? [];
  const columnOf = (issue: Issue) => columns.findIndex((c) => c.statusIds.includes(issue.status?.id ?? ""));

  const moveTo = async (issue: Issue, colIndex: number) => {
    const column = columns[colIndex];
    if (!column || colIndex === columnOf(issue)) return;
    setNotice(null);
    try {
      const res = await fetch(`${API}/api/issues/${issue.key}`);
      if (!res.ok) throw new Error(`${res.status}`);
      const detail = (await res.json()) as IssueDetail;
      const transition = detail.transitions.find((t) => t.toStatusId && column.statusIds.includes(t.toStatusId));
      if (!transition) {
        setNotice(`${issue.key} can't move from "${issue.status.name}" to "${column.name}" — the workflow has no direct transition.`);
        return;
      }
      queryClient.setQueryData(queryKey, (old: BoardIssuesResponse | undefined) => old && {
        ...old,
        issues: old.issues.map((i) => i.key === issue.key ? { ...i, status: { ...i.status, id: transition.toStatusId, name: column.name } } : i),
      });
      transitionMutation.mutate({ issueKey: issue.key, transitionId: transition.id });
    } catch {
      setNotice(`Couldn't load transitions for ${issue.key}.`);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveIssue(null);
    const issue = event.active.data.current?.issue as Issue | undefined;
    const colIndex = event.over?.data.current?.colIndex as number | undefined;
    if (issue && colIndex !== undefined) moveTo(issue, colIndex);
  };

  if (isLoading) return <LoadingSpinner message="Loading board…" />;
  if (error) return <ErrorDisplay error={error as Error} />;
  if (!data) return null;

  const placed = data.issues.filter((i) => columnOf(i) >= 0);
  const lanes = groupIntoLanes(placed, swimlane);
  const gridStyle = { gridTemplateColumns: `repeat(${columns.length}, minmax(240px, 1fr))` };
  const toggleLane = (key: string) =>
    setCollapsedLanes((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={(e: DragStartEvent) => setActiveIssue((e.active.data.current?.issue as Issue) ?? null)}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveIssue(null)}
    >
      <div className="px-4 py-3 sm:px-6" data-testid="jira-board">
        {/* Controls */}
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <div className="flex items-center gap-1.5">
          {boards.length > 1 ? (
            <SearchableSelect
              ariaLabel="Board"
              value={String(boardId)}
              onChange={(v) => setBoardByProject({ ...boardByProject, [project]: Number(v) })}
              options={boards.map((b) => ({ value: String(b.id), label: b.name }))}
              clearable={false}
            />
          ) : (
            <span className="font-medium text-zinc-200">{data.board.name}</span>
          )}
          <OpenInJira path={`/secure/RapidBoard.jspa?rapidView=${boardId}`} />
          </div>
          <div className="flex items-center gap-2">
          <span className="text-zinc-500">Swimlanes</span>
          <SearchableSelect
            ariaLabel="Swimlane grouping"
            value={swimlane}
            onChange={(v) => setSwimlane(v as JiraSwimlane)}
            options={[
              { value: "none", label: "None" },
              { value: "epic", label: "Epic / parent" },
              { value: "assignee", label: "Assignee" },
              { value: "priority", label: "Priority" },
            ]}
            clearable={false}
          />
          </div>
          {data.hasBacklog && (
            <label className={`flex h-[34px] items-center gap-2 rounded-md border px-3 transition-colors cursor-pointer ${showBacklog ? "border-blue-500/60 bg-blue-950/30 text-zinc-200" : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-zinc-600"}`}>
              <input type="checkbox" checked={showBacklog} onChange={(e) => setShowBacklog(e.target.checked)} aria-label="Show backlog column" className="accent-blue-600" />
              Backlog
            </label>
          )}
          <span className="ml-auto text-xs text-zinc-500" title={data.doneDays ? `Done issues older than ${data.doneDays} days are hidden, like on Jira` : undefined}>
            {placed.length} issues{data.doneDays ? ` · Done: last ${data.doneDays} days` : ""}
          </span>
        </div>

        {data.truncated && (
          <p className="mb-2 rounded border border-amber-700 bg-amber-900/30 px-3 py-1.5 text-xs text-amber-300">
            Showing the first {data.issues.length} of {data.total} issues — use filters to narrow the board.
          </p>
        )}
        {notice && (
          <p className="mb-2 flex items-center justify-between gap-2 rounded border border-red-800 bg-red-950/40 px-3 py-1.5 text-xs text-red-300" role="alert">
            {notice}
            <button onClick={() => setNotice(null)} className="text-red-300 hover:text-white cursor-pointer" aria-label="Dismiss">✕</button>
          </p>
        )}

        <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6" role="region" aria-label="Kanban board">
          <div className="grid gap-3" style={{ ...gridStyle, minWidth: columns.length * 252 }}>
            {/* Column headers */}
            {columns.map((c, i) => (
              <div key={c.name} className="flex items-center gap-2 rounded-lg bg-zinc-900/70 px-3 py-2.5" data-testid="board-column-header">
                <span className={`h-2 w-2 shrink-0 rounded-full ${columnTone(i, columns.length)}`} aria-hidden="true" />
                <h3 className="truncate text-xs font-semibold uppercase tracking-wide text-zinc-400" title={c.name}>{c.name}</h3>
                <span className="ml-auto text-xs tabular-nums text-zinc-500">{placed.filter((x) => columnOf(x) === i).length}</span>
              </div>
            ))}

            {/* Lanes */}
            {lanes.map((lane) => {
              const collapsed = collapsedLanes.has(lane.key);
              return (
                <div key={lane.key} className="contents" data-testid="board-lane">
                  {swimlane !== "none" && (
                    <div className="col-span-full flex items-center gap-2 border-b border-zinc-800 pb-1 pt-2 text-xs">
                      <button onClick={() => toggleLane(lane.key)} className="flex min-w-0 items-center gap-1.5 text-zinc-300 hover:text-zinc-100 cursor-pointer" aria-expanded={!collapsed}>
                        <span className={`transition-transform ${collapsed ? "" : "rotate-90"}`}>▶</span>
                        <span className={`truncate font-medium ${lane.parent ? `rounded px-1.5 py-0.5 ${epicChipClass(lane.parent.color)}` : ""}`}>{lane.label}</span>
                        <span className="text-zinc-600">({lane.issues.length})</span>
                      </button>
                      {lane.parent && (
                        <button onClick={() => onSelectIssue?.(lane.parent!.key)} className="font-mono text-blue-400 hover:text-blue-300 cursor-pointer" title={`Open ${lane.parent.type?.name || "parent"}`}>
                          {lane.parent.key}
                        </button>
                      )}
                    </div>
                  )}
                  {!collapsed && columns.map((c, i) => (
                    <BoardCell key={`${lane.key}::${c.name}`} id={`${lane.key}::${i}`} colIndex={i}>
                      {lane.issues.filter((x) => columnOf(x) === i).map((issue) => (
                        <DraggableCard
                          key={issue.key}
                          issue={issue}
                          onSelect={onSelectIssue}
                          showParent={swimlane !== "epic"}
                          onMoveLeft={i > 0 ? () => moveTo(issue, i - 1) : undefined}
                          onMoveRight={i < columns.length - 1 ? () => moveTo(issue, i + 1) : undefined}
                        />
                      ))}
                    </BoardCell>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <DragOverlay>{activeIssue ? <DraggableCard issue={activeIssue} isDragOverlay /> : null}</DragOverlay>
    </DndContext>
  );
}
