import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StatusBadge } from "../../components/ui/StatusBadge";
import type { SprintInfo, SprintIssue } from "./sprintTypes";
import { API } from "../../lib/api";
import { useEscapeKey } from "../../lib/hooks";

export function CreateSprintModal({ boardId, onClose }: { boardId: number; onClose: () => void }) {
  useEscapeKey(onClose);
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState("");

  const createMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = { name, board_id: boardId };
      if (goal) body.goal = goal;
      if (startDate) body.start_date = new Date(startDate).toISOString();
      if (endDate) body.end_date = new Date(endDate).toISOString();
      const res = await fetch(`${API}/api/sprints`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sprints"] });
      onClose();
    },
    onError: () => setError("Failed to create sprint"),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" data-testid="create-sprint-modal">
      <div className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl mx-4" role="dialog" aria-label="Create sprint">
        <h2 className="text-lg font-bold text-zinc-100 mb-4">Create Sprint</h2>
        {error && <div className="mb-3 rounded-md bg-red-900/50 border border-red-700 px-3 py-2 text-sm text-red-300">{error}</div>}
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Name *</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" placeholder="Sprint name" data-testid="sprint-name-input" />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Goal</label>
            <textarea value={goal} onChange={(e) => setGoal(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none resize-none" rows={2} placeholder="Sprint goal" data-testid="sprint-goal-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" data-testid="sprint-start-date" />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">End Date</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" data-testid="sprint-end-date" />
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">Cancel</button>
          <button onClick={() => createMutation.mutate()} disabled={!name.trim() || createMutation.isPending} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer" data-testid="create-sprint-submit">
            {createMutation.isPending ? "Creating…" : "Create Sprint"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function EditSprintModal({ sprint, onClose }: { sprint: SprintInfo; onClose: () => void }) {
  useEscapeKey(onClose);
  const queryClient = useQueryClient();
  const [name, setName] = useState(sprint.name);
  const [goal, setGoal] = useState(sprint.goal);
  const [startDate, setStartDate] = useState(sprint.startDate ? sprint.startDate.slice(0, 10) : "");
  const [endDate, setEndDate] = useState(sprint.endDate ? sprint.endDate.slice(0, 10) : "");
  const [error, setError] = useState("");

  const updateMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {};
      if (name !== sprint.name) body.name = name;
      if (goal !== sprint.goal) body.goal = goal;
      if (startDate && startDate !== sprint.startDate?.slice(0, 10)) body.start_date = new Date(startDate).toISOString();
      if (endDate && endDate !== sprint.endDate?.slice(0, 10)) body.end_date = new Date(endDate).toISOString();
      const res = await fetch(`${API}/api/sprints/${sprint.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sprints"] });
      onClose();
    },
    onError: () => setError("Failed to update sprint"),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" data-testid="edit-sprint-modal">
      <div className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl mx-4" role="dialog" aria-label="Edit sprint">
        <h2 className="text-lg font-bold text-zinc-100 mb-4">Edit Sprint</h2>
        {error && <div className="mb-3 rounded-md bg-red-900/50 border border-red-700 px-3 py-2 text-sm text-red-300">{error}</div>}
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" data-testid="edit-sprint-name" />
          </div>
          <div>
            <label className="block text-xs text-zinc-400 mb-1">Goal</label>
            <textarea value={goal} onChange={(e) => setGoal(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none resize-none" rows={2} data-testid="edit-sprint-goal" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" data-testid="edit-sprint-start" />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">End Date</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" data-testid="edit-sprint-end" />
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">Cancel</button>
          <button onClick={() => updateMutation.mutate()} disabled={!name.trim() || updateMutation.isPending} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer" data-testid="edit-sprint-submit">
            {updateMutation.isPending ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ManageSprintScopeModal({ sprintId, currentIssues, onClose, onSelectIssue }: { sprintId: number; currentIssues: SprintIssue[]; onClose: () => void; onSelectIssue?: (key: string) => void }) {
  useEscapeKey(onClose);
  const queryClient = useQueryClient();
  const [issueKey, setIssueKey] = useState("");
  const [error, setError] = useState("");

  const addMutation = useMutation({
    mutationFn: async (key: string) => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/issues`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ issues: [key] }) });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sprint-issues", sprintId] });
      setIssueKey("");
      setError("");
    },
    onError: () => setError("Failed to add issue"),
  });

  const removeMutation = useMutation({
    mutationFn: async (key: string) => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/issues/${key}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sprint-issues", sprintId] });
    },
    onError: () => setError("Failed to remove issue"),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" data-testid="manage-scope-modal">
      <div className="w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-900 p-6 shadow-xl mx-4" role="dialog" aria-label="Manage sprint scope">
        <h2 className="text-lg font-bold text-zinc-100 mb-4">Manage Sprint Scope</h2>
        {error && <div className="mb-3 rounded-md bg-red-900/50 border border-red-700 px-3 py-2 text-sm text-red-300">{error}</div>}
        <div className="flex gap-2 mb-4">
          <input value={issueKey} onChange={(e) => setIssueKey(e.target.value.toUpperCase())} className="flex-1 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none" placeholder="Issue key (e.g. PROJ-5)" data-testid="scope-issue-input" onKeyDown={(e) => { if (e.key === "Enter" && issueKey.trim()) addMutation.mutate(issueKey.trim()); }} />
          <button onClick={() => { if (issueKey.trim()) addMutation.mutate(issueKey.trim()); }} disabled={!issueKey.trim() || addMutation.isPending} className="rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer" data-testid="add-issue-btn">
            {addMutation.isPending ? "Adding…" : "Add"}
          </button>
        </div>
        <div className="space-y-1 max-h-[300px] overflow-y-auto">
          {currentIssues.length === 0 ? (
            <p className="text-sm text-zinc-500 text-center py-4">No issues in sprint</p>
          ) : currentIssues.map((issue) => (
            <div key={issue.key} className="flex items-center gap-2 text-sm rounded-md bg-zinc-800 px-3 py-2">
              <button onClick={() => { if (onSelectIssue) { onSelectIssue(issue.key); onClose(); } }} className="font-mono text-xs text-blue-400 hover:text-blue-300 hover:underline cursor-pointer" data-testid={`scope-issue-link-${issue.key}`}>{issue.key}</button>
              <span className="text-zinc-300 truncate flex-1">{issue.summary}</span>
              <StatusBadge status={issue.status} />
              <button onClick={() => removeMutation.mutate(issue.key)} disabled={removeMutation.isPending} className="text-red-400 hover:text-red-300 text-xs cursor-pointer" aria-label={`Remove ${issue.key}`} data-testid={`remove-issue-${issue.key}`}>
                Remove
              </button>
            </div>
          ))}
        </div>
        <div className="flex justify-end mt-4">
          <button onClick={onClose} className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">Close</button>
        </div>
      </div>
    </div>
  );
}
