import { Collapsible } from "../../components/ui/Collapsible";
import { useAssignableUsers } from "../../lib/users";
import { Icon } from "../../components/ui/Icon";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AdfRenderer, AttachmentViewerContext, AttachmentsContext } from "../../components/editor/AdfRenderer";
import { InlineEditDate, InlineEditLabels, InlineEditSelect, InlineEditText } from "../../components/editor/InlineEdit";
import { RichTextEditor, preloadRichTextEditor } from "../../components/editor/LazyRichTextEditor";
import { adfIsEditable } from "../../components/editor/adf";
import { ErrorDisplay, LoadingSpinner } from "../../components/ui/Feedback";
import { OpenInJira } from "../../components/ui/OpenInJira";
import { SearchableSelect } from "../../components/ui/SearchableSelect";
import { IssueTypeIcon, PriorityIcon, StatusBadge, statusColor } from "../../components/ui/StatusBadge";
import { AgentRunChip, DueChip, PeopleStack, SinceChip, agentRunFromComments, useIssueActivity } from "./IssueContext";
import { useIssueComments } from "./Comments";
import { AttachmentList } from "./Attachments";
import { AttachmentViewer } from "./AttachmentViewer";
import { ConfluenceLinks } from "./ConfluenceLinks";
import { CommentsSection } from "./Comments";
import { ChildIssues, LinkedIssues } from "./Hierarchy";
import { TimeTrackingBar, WorklogHistory } from "./TimeTracking";
import { API, CACHE_DETAIL, CACHE_STATIC } from "../../lib/api";
import { offlineFetch } from "../../lib/offline";
import type { AdfNode, IssueDetail, JiraPriority } from "../../types";

/* ── Issue Detail Panel ── */

export const FALLBACK_PRIORITIES = ["Highest", "High", "Medium", "Low", "Lowest"];

export function IssueDetailPanel({
  issueKey,
  onClose,
  projectKey,
  isOnline = true,
  queueMutation,
  onOpenIssue,
  focusComment,
}: {
  issueKey: string;
  onClose: () => void;
  projectKey?: string;
  isOnline?: boolean;
  queueMutation?: (url: string, method: string, body: unknown, desc: string) => Promise<void>;
  /** Navigate the panel to another issue (parent, child, linked). */
  onOpenIssue?: (key: string) => void;
  /** Scroll to and highlight this comment once comments load (from a notification). */
  focusComment?: { id: string; nonce: number } | null;
}) {
  const queryClient = useQueryClient();
  // In-app attachment viewer (by attachment id; null = closed).
  const [viewerId, setViewerId] = useState<string | null>(null);
  const openAttachment = useCallback((id: string) => setViewerId(id), []);
  const closeViewer = useCallback(() => setViewerId(null), []);
  // Fetch the editor in the background once an issue is open, so Edit / Comment open instantly.
  useEffect(() => {
    const t = setTimeout(preloadRichTextEditor, 1500);
    return () => clearTimeout(t);
  }, []);

  const { data: issue, isLoading, error } = useQuery({
    queryKey: ["issue", issueKey],
    queryFn: async () => {
      const res = await fetch(`${API}/api/issues/${issueKey}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<IssueDetail>;
    },
    enabled: !!issueKey,
    staleTime: CACHE_DETAIL,
  });

  const resolvedProjectKey = projectKey || issue?.project?.key;

  const { data: priorities } = useQuery({
    queryKey: ["priorities"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/priorities`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraPriority[]>;
    },
    staleTime: CACHE_STATIC,
  });

  // Assignee picker: Jira's assignable-user search, so anyone on the site can be found by name.
  const assignable = useAssignableUsers(resolvedProjectKey);

  const updateMutation = useMutation({
    mutationFn: async (fields: { summary?: string; description?: string; description_adf?: AdfNode; priority?: string; assignee?: string; duedate?: string | null; labels?: string[] }) => {
      const url = `${API}/api/issues/${issueKey}`;
      const init: RequestInit = { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields) };
      const res = queueMutation
        ? await offlineFetch(url, init, queueMutation, isOnline, `Update ${issueKey}`)
        : await fetch(url, init);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
      queryClient.invalidateQueries({ queryKey: ["issues"] });
    },
  });

  const transitionMutation = useMutation({
    mutationFn: async (transitionId: string) => {
      const url = `${API}/api/issues/${issueKey}/transition`;
      const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transition_id: transitionId }) };
      const res = queueMutation
        ? await offlineFetch(url, init, queueMutation, isOnline, `Transition ${issueKey}`)
        : await fetch(url, init);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
      queryClient.invalidateQueries({ queryKey: ["issues"] });
    },
  });

  // Context like Home's rows: days in status and who worked on it (reused from Home's batch when
  // opened from there), and the Agent run step with its run and PRs from the bot's comments.
  const activity = useIssueActivity(issue?.id);
  const commentPages = useIssueComments(issueKey);
  const agentRun = useMemo(
    () => agentRunFromComments((commentPages.data?.pages ?? []).flatMap((p) => p.comments ?? [])),
    [commentPages.data],
  );

  const [editingDescription, setEditingDescription] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (editingDescription) {
          setEditingDescription(false);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, editingDescription]);

  if (isLoading) {
    return (
      <div className="fixed inset-0 z-50 flex" role="dialog" aria-label="Issue detail">
        <div className="hidden md:block md:w-[10%] bg-black/50" onClick={onClose} />
        <div className="w-full md:w-[90%] bg-zinc-950 border-l border-zinc-800 p-6 overflow-y-auto">
          <LoadingSpinner message="Loading issue…" />
        </div>
      </div>
    );
  }

  if (error || !issue) {
    return (
      <div className="fixed inset-0 z-50 flex" role="dialog" aria-label="Issue detail">
        <div className="hidden md:block md:w-[10%] bg-black/50" onClick={onClose} />
        <div className="w-full md:w-[90%] bg-zinc-950 border-l border-zinc-800 p-6 overflow-y-auto">
          <ErrorDisplay error={error as Error || new Error("Issue not found")} />
          <button onClick={onClose} className="mt-4 text-zinc-400 hover:text-zinc-200 text-sm cursor-pointer">Close</button>
        </div>
      </div>
    );
  }

  const formatDateTime = (d: string | null) => {
    if (!d) return "—";
    try {
      return new Date(d).toLocaleString();
    } catch {
      return d;
    }
  };

  // Only rare text formatting (colour, sub/superscript) can't round-trip through the editor.
  const descriptionEditable = adfIsEditable(issue.descriptionAdf);

  return (
    <AttachmentsContext.Provider value={issue.attachments ?? []}>
    <AttachmentViewerContext.Provider value={openAttachment}>
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-label="Issue detail">
      <div className="hidden md:block md:w-[10%] bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="w-full md:w-[90%] bg-zinc-950 border-l border-zinc-800 overflow-y-auto flex flex-col">
        {/* Panel header */}
        <div className="border-b border-zinc-800 px-4 sm:px-6 py-3 shrink-0 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1.5 text-xs text-zinc-500">
                <IssueTypeIcon type={issue.type} />
                {issue.type?.name}
              </span>
              <span className="font-mono text-blue-400 font-semibold">{issue.key}</span>
              <OpenInJira path={`/browse/${issue.key}`} className="text-xs" />
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
                aria-label="Close detail panel"
              >
                ✕
              </button>
            </div>
          </div>
        </div>

        {/* Panel body */}
        <div className="flex-1 px-4 sm:px-6 py-4 space-y-6">
          {/* Summary (editable), with the parent epic/initiative above it */}
          <div>
            {issue.parent && (
              <button
                onClick={() => onOpenIssue?.(issue.parent!.key)}
                className="mb-1 flex max-w-full items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
                title={`Open parent ${issue.parent.type?.name ?? ""}`}
                data-testid="issue-parent"
              >
                {issue.parent.type?.iconUrl && <img src={issue.parent.type.iconUrl} alt="" className="h-3.5 w-3.5 shrink-0" />}
                <span className="shrink-0 font-mono text-blue-400">{issue.parent.key}</span>
                <span className="truncate">{issue.parent.summary}</span>
                <span className="shrink-0 text-zinc-600">/</span>
              </button>
            )}
            <h2 className="text-lg sm:text-xl font-bold text-zinc-100">
              <InlineEditText
                value={issue.summary}
                onSave={(v) => updateMutation.mutate({ summary: v })}
                label="summary"
              />
            </h2>
          </div>

          {/* Status + Priority row (+ a shortcut down to the comments) */}
          <div className="flex flex-wrap gap-4 items-start">
            {/* Status transition */}
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs text-zinc-500">
                Status {activity?.since && <SinceChip since={activity.since} min={1} />}
              </label>
              {issue.transitions?.length > 0 ? (
                <SearchableSelect
                  ariaLabel="Transition status"
                  value=""
                  displayLabel={issue.status?.name}
                  tone={statusColor(issue.status?.name, issue.status?.category)}
                  onChange={(v) => { if (v) transitionMutation.mutate(v); }}
                  options={issue.transitions.map((t) => ({ value: t.id, label: t.name }))}
                  clearable={false}
                />
              ) : (
                <StatusBadge status={issue.status?.name} category={issue.status?.category} />
              )}
              {transitionMutation.isPending && <span className="text-xs text-zinc-500 ml-2">Saving...</span>}
            </div>

            {/* Priority (editable) */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Priority</label>
              {/* Same height and text size as the Status select so the row lines up. */}
              <div className="flex h-[34px] items-center gap-2 text-sm leading-5">
                <PriorityIcon priority={issue.priority?.name} />
                <InlineEditSelect
                  value={issue.priority?.name}
                  options={priorities?.map((p) => p.name) || FALLBACK_PRIORITIES}
                  onSave={(v) => updateMutation.mutate({ priority: v })}
                  label="priority"
                />
              </div>
            </div>
            <button
              onClick={() => document.getElementById(`comments-${issue.key}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="inline-flex w-full items-center justify-center gap-1.5 self-end rounded-md sm:ml-auto sm:w-auto border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-600 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
              title="Jump to comments"
            >
              <Icon name="message" className="h-3.5 w-3.5" /> Comments{issue.commentCount ? ` (${issue.commentCount})` : ""}
              <Icon name="chevron-down" className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Agent run: latest step, run and PRs (from the bot's comments) */}
          {agentRun && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs" data-testid="agent-run-card">
              <span className="font-medium text-zinc-400">Agent run</span>
              <AgentRunChip stage={agentRun.stage} />
              {agentRun.runUrl && (
                <a href={agentRun.runUrl} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-300">
                  Run #{agentRun.runUrl.match(/runs\/(\d+)/)?.[1]} ↗
                </a>
              )}
              {agentRun.prs.map((pr) => (
                <a key={pr.href} href={pr.href} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-300">
                  {pr.text.length < 40 ? pr.text : `PR #${pr.href.match(/pull\/(\d+)/)?.[1]}`} ↗
                </a>
              ))}
              {agentRun.at && <span className="ml-auto text-zinc-500">{new Date(agentRun.at).toLocaleDateString()}</span>}
            </div>
          )}

          {/* Description (ADF with rich text edit, or editable plain text) */}
          <div>
            <div className="mb-1 flex min-h-6 items-center gap-2">
              <label className="mr-auto block text-xs text-zinc-500">Description</label>
              {!editingDescription && descriptionEditable && (
                <button
                  onClick={() => setEditingDescription(true)}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400 transition-colors hover:border-zinc-600 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
                  aria-label={issue.descriptionAdf ? "Edit description" : "Add description"}
                  title={issue.descriptionAdf ? "Edit description" : "Add description"}
                >
                  <Icon name={issue.descriptionAdf ? "edit" : "plus"} className="h-3.5 w-3.5" /> {issue.descriptionAdf ? "Edit" : "Add"}
                </button>
              )}
              {!descriptionEditable && (
                <span className="text-xs text-zinc-500" title="Uses text colour or sub/superscript formatting this editor can't preserve">
                  Edit in Jira <OpenInJira path={`/browse/${issue.key}`} />
                </span>
              )}
            </div>
            {editingDescription ? (
              <RichTextEditor
                initialAdf={issue.descriptionAdf}
                issueKey={issue.key}
                onSave={(adf) => {
                  updateMutation.mutate({ description_adf: adf });
                  setEditingDescription(false);
                }}
                onCancel={() => setEditingDescription(false)}
              />
            ) : issue.descriptionAdf ? (
              // Read-only: clicking text, links or images must not start editing (use Edit).
              <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4" data-testid="description">
                <Collapsible testId="description-collapsible">
                  <AdfRenderer node={issue.descriptionAdf} />
                </Collapsible>
              </div>
            ) : (
              <p className="text-sm italic text-zinc-600" data-testid="description-empty">No description.</p>
            )}
          </div>

          {/* Attachments */}
          <AttachmentList attachments={issue.attachments ?? []} />

          {/* Hierarchy: an epic's issues or a story's subtasks, then issue links */}
          <ChildIssues issueKey={issueKey} onOpen={onOpenIssue} />
          <LinkedIssues links={issue.links ?? []} onOpen={onOpenIssue} />
          <ConfluenceLinks issueKey={issue.key} />

          {/* Metadata grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            {/* Assignee (editable) */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Assignee</label>
              <div className="flex items-center gap-2 text-zinc-200">
                {issue.assignee?.avatarUrl && (
                  <img src={issue.assignee.avatarUrl} alt="" className="w-5 h-5 rounded-full" />
                )}
                <InlineEditSelect
                  value={issue.assignee?.accountId || ""}
                  displayValue={issue.assignee?.displayName || ""}
                  options={assignable.options}
                  onSave={(v) => updateMutation.mutate({ assignee: v })}
                  label="assignee"
                  placeholder="Unassigned"
                  onSearch={assignable.setQuery}
                  loading={assignable.loading}
                />
              </div>
            </div>

            {/* Reporter */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Reporter</label>
              <div className="flex items-center gap-2 text-zinc-300">
                {issue.reporter?.avatarUrl && (
                  <img src={issue.reporter.avatarUrl} alt="" className="w-5 h-5 rounded-full" />
                )}
                <span>{issue.reporter?.displayName || "—"}</span>
              </div>
            </div>

            {/* Who has worked on it */}
            {activity?.people?.length ? (
              <div className="sm:col-span-2">
                <label className="block text-xs text-zinc-500 mb-1">Worked on by</label>
                <div className="flex flex-wrap items-center gap-3">
                  <PeopleStack people={activity.people} max={6} className="flex" />
                  <span className="min-w-0 truncate text-xs text-zinc-400">{activity.people.map((p) => p.displayName).join(", ")}</span>
                </div>
              </div>
            ) : null}

            {/* Labels (editable) */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Labels</label>
              <InlineEditLabels
                labels={issue.labels || []}
                onSave={(newLabels) => updateMutation.mutate({ labels: newLabels })}
              />
            </div>

            {/* Due Date (editable) */}
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs text-zinc-500">
                Due Date {issue.dueDate && issue.status?.category !== "done" && <DueChip date={issue.dueDate} quiet />}
              </label>
              <InlineEditDate
                value={issue.dueDate}
                onSave={(v) => updateMutation.mutate({ duedate: v })}
                label="due date"
              />
            </div>

            {/* Created */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Created</label>
              <span className="text-zinc-400 text-xs">{formatDateTime(issue.created)}</span>
            </div>

            {/* Updated */}
            <div>
              <label className="block text-xs text-zinc-500 mb-1">Updated</label>
              <span className="text-zinc-400 text-xs">{formatDateTime(issue.updated)}</span>
            </div>
          </div>

          {/* Time Tracking */}
          <TimeTrackingBar timeTracking={issue.timeTracking} />

          {/* Work Log History */}
          <WorklogHistory issueKey={issueKey} />

          {/* Mutation feedback */}
          {updateMutation.isPending && <p className="text-xs text-zinc-500">Saving changes...</p>}
          {updateMutation.isError && <p className="text-xs text-red-400">Failed to save changes.</p>}

          {/* Comments */}
          <CommentsSection issueKey={issueKey} commentCount={issue.commentCount} focusComment={focusComment} />
        </div>
      </div>

    </div>
      {viewerId && (issue.attachments ?? []).some((a) => a.id === viewerId) && (
        <AttachmentViewer
          attachments={issue.attachments ?? []}
          index={(issue.attachments ?? []).findIndex((a) => a.id === viewerId)}
          onIndexChange={(i) => setViewerId((issue.attachments ?? [])[i]?.id ?? null)}
          onClose={closeViewer}
        />
      )}
    </AttachmentViewerContext.Provider>
    </AttachmentsContext.Provider>
  );
}
