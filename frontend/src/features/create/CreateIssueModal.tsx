import { useAssignableUsers } from "../../lib/users";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { SearchableSelect } from "../../components/ui/SearchableSelect";
import { API, CACHE_STATIC } from "../../lib/api";
import { useEscapeKey } from "../../lib/hooks";
import { offlineFetch } from "../../lib/offline";
import type { Issue, JiraPriority } from "../../types";

/* ── Create Issue Modal ── */

/** Preferred default type when the project has it; otherwise its first type. */
const DEFAULT_TYPE = "Task";

export const CREATE_FIELD_CLASS =
  "w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none";

export function CreateIssueModal({
  onClose,
  defaultProject,
  isOnline = true,
  queueMutation,
}: {
  onClose: () => void;
  defaultProject: string;
  isOnline?: boolean;
  queueMutation?: (url: string, method: string, body: unknown, desc: string) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const backdropRef = useRef<HTMLDivElement>(null);

  useEscapeKey(onClose);
  const [formProject, setFormProject] = useState(defaultProject);
  const [summary, setSummary] = useState("");
  const [issueType, setIssueType] = useState("Task");
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<{ project?: string; summary?: string }>({});
  const [submitError, setSubmitError] = useState("");

  const { data: projects } = useQuery({
    queryKey: ["projects"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ key: string; name: string; id: string; avatarUrl?: string }[]>;
    },
    staleTime: CACHE_STATIC,
  });

  const { data: priorities } = useQuery({
    queryKey: ["priorities"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/priorities`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraPriority[]>;
    },
    staleTime: CACHE_STATIC,
  });

  // Types come from the chosen project's own scheme (e.g. some projects add Initiative).
  const { data: issueTypes, isFetching: loadingTypes } = useQuery({
    queryKey: ["issue-types", formProject],
    queryFn: async () => {
      const res = await fetch(`${API}/api/projects/${encodeURIComponent(formProject)}/issue-types`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ id: string; name: string; iconUrl: string }[]>;
    },
    enabled: !!formProject,
    staleTime: CACHE_STATIC,
  });
  useEffect(() => {
    if (!issueTypes?.length || issueTypes.some((t) => t.name === issueType)) return;
    setIssueType(issueTypes.find((t) => t.name === DEFAULT_TYPE)?.name ?? issueTypes[0].name);
  }, [issueTypes, issueType]);

  const assignable = useAssignableUsers(formProject || undefined);
  const members = assignable.users;

  const createMutation = useMutation({
    mutationFn: async (data: { project: string; summary: string; issue_type: string; priority?: string; assignee?: string; description?: string }) => {
      const url = `${API}/api/issues`;
      const init: RequestInit = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
      const res = queueMutation
        ? await offlineFetch(url, init, queueMutation, isOnline, `Create issue in ${data.project}`)
        : await fetch(url, init);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ id: string; key: string; self: string }>;
    },
    onSuccess: (data) => {
      // Optimistic: add a placeholder issue to the cache immediately
      // The List's cache is paged ({ pages }); the category board's is a single page ({ issues }).
      type Page = { issues: Issue[]; total?: number };
      queryClient.setQueriesData<Page | { pages: Page[]; pageParams: unknown[] }>(
        { queryKey: ["issues"] },
        (old) => {
          if (!old) return old;
          const newIssue: Issue = {
            id: data.id,
            key: data.key,
            summary,
            status: { name: "To Do", category: "new" },
            priority: { name: priority || "Medium", iconUrl: "" },
            assignee: assignee && members
              ? (() => {
                  const m = members.find((mem) => mem.accountId === assignee);
                  return m ? { accountId: m.accountId, displayName: m.displayName, avatarUrl: m.avatarUrl } : null;
                })()
              : null,
            type: { name: issueType, iconUrl: "" },
            updated: new Date().toISOString(),
          };
          if ("pages" in old) {
            const [first, ...rest] = old.pages;
            return first ? { ...old, pages: [{ ...first, issues: [newIssue, ...first.issues] }, ...rest] } : old;
          }
          return { ...old, issues: [newIssue, ...old.issues], total: (old.total ?? old.issues.length) + 1 };
        },
      );
      // Then invalidate to get fresh data from server
      queryClient.invalidateQueries({ queryKey: ["issues"] });
      onClose();
    },
    onError: () => {
      setSubmitError("Failed to create issue. Please try again.");
    },
  });

  const validate = (): boolean => {
    const newErrors: { project?: string; summary?: string } = {};
    if (!formProject) newErrors.project = "Project is required";
    if (!summary.trim()) newErrors.summary = "Summary is required";
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError("");
    if (!validate()) return;
    createMutation.mutate({
      project: formProject,
      summary: summary.trim(),
      issue_type: issueType,
      ...(priority && { priority }),
      ...(assignee && { assignee }),
      ...(description.trim() && { description: description.trim() }),
    });
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[10vh] overflow-y-auto"
      onClick={(e) => e.target === backdropRef.current && onClose()}
      role="dialog"
      aria-label="Create issue"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <h2 className="text-lg font-semibold text-zinc-100">Create Issue</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
            aria-label="Close create modal"
          >
            ✕
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4 p-4">
          {submitError && (
            <div className="rounded-md bg-red-900/50 border border-red-700 px-3 py-2 text-sm text-red-300" role="alert">
              {submitError}
            </div>
          )}

          {/* Project */}
          <div>
            <label htmlFor="create-project" className="block text-sm font-medium text-zinc-300 mb-1">
              Project <span className="text-red-400">*</span>
            </label>
            <SearchableSelect
              id="create-project"
              value={formProject}
              onChange={(v) => { setFormProject(v); setAssignee(""); setErrors((prev) => ({ ...prev, project: undefined })); }}
              options={(projects || []).map((p) => ({ value: p.key, label: `${p.key} — ${p.name}` }))}
              placeholder="Select project..."
              className="w-full"
            />
            {errors.project && <p className="mt-1 text-xs text-red-400">{errors.project}</p>}
          </div>

          {/* Summary */}
          <div>
            <label htmlFor="create-summary" className="block text-sm font-medium text-zinc-300 mb-1">
              Summary <span className="text-red-400">*</span>
            </label>
            <input
              id="create-summary"
              type="text"
              value={summary}
              onChange={(e) => { setSummary(e.target.value); setErrors((prev) => ({ ...prev, summary: undefined })); }}
              className={CREATE_FIELD_CLASS}
              placeholder="What needs to be done?"
              autoFocus
            />
            {errors.summary && <p className="mt-1 text-xs text-red-400">{errors.summary}</p>}
          </div>

          {/* Type + Priority row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="create-type" className="block text-sm font-medium text-zinc-300 mb-1">Type</label>
              <SearchableSelect
                id="create-type"
                value={issueType}
                onChange={setIssueType}
                options={(issueTypes ?? []).map((t) => ({ value: t.name, label: t.name }))}
                placeholder={!formProject ? "Pick a project" : loadingTypes ? "Loading…" : "No types"}
                displayLabel={!formProject ? "Pick a project" : issueTypes?.some((t) => t.name === issueType) ? undefined : loadingTypes ? "Loading…" : undefined}
                disabled={!formProject}
                loading={loadingTypes}
                clearable={false}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="create-priority" className="block text-sm font-medium text-zinc-300 mb-1">Priority</label>
              <SearchableSelect
                id="create-priority"
                value={priority}
                onChange={setPriority}
                options={(priorities ?? []).map((p) => ({ value: p.name, label: p.name }))}
                placeholder="Default"
                className="w-full"
              />
            </div>
          </div>

          {/* Assignee */}
          <div>
            <label htmlFor="create-assignee" className="block text-sm font-medium text-zinc-300 mb-1">Assignee</label>
            <SearchableSelect
              id="create-assignee"
              value={assignee}
              onChange={setAssignee}
              options={assignable.options}
              displayLabel={assignee ? assignable.labelFor(assignee) : undefined}
              onSearch={assignable.setQuery}
              loading={assignable.loading}
              placeholder="Unassigned"
              className="w-full"
              disabled={!formProject}
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="create-description" className="block text-sm font-medium text-zinc-300 mb-1">Description</label>
            <textarea
              id="create-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={`${CREATE_FIELD_CLASS} min-h-[100px] resize-y`}
              placeholder="Add a description..."
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
            >
              {createMutation.isPending ? "Creating..." : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
