import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell } from "recharts";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { EmptyState, LoadingSpinner } from "../../components/ui/Feedback";
import { OpenInJira } from "../../components/ui/OpenInJira";
import { SearchableSelect } from "../../components/ui/SearchableSelect";
import { StatusBadge } from "../../components/ui/StatusBadge";
import { CreateSprintModal, EditSprintModal, ManageSprintScopeModal } from "./SprintModals";
import { SPRINT_CHART_COLORS } from "./sprintTypes";
import type { BurndownPoint, SprintInfo, SprintIssue, VelocityEntry } from "./sprintTypes";
import { API, CACHE_LIST, CACHE_STATIC } from "../../lib/api";
import { isString, usePersistentState } from "../../lib/storage";

export function SprintDashboard({ project, onSelectIssue }: { project: string; onSelectIssue?: (key: string) => void }) {
  const queryClient = useQueryClient();
  const [selectedSprintId, setSelectedSprintId] = useState<number | null>(null);
  const [sprintStateFilter, setSprintStateFilter] = usePersistentState("jira-ui-sprint-state", "active,future", isString);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showScopeModal, setShowScopeModal] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"start" | "complete" | "delete" | null>(null);

  // Fetch available sprints filtered by state
  const { data: sprintsData, isLoading: sprintsLoading } = useQuery({
    queryKey: ["sprints", project, sprintStateFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (project) params.set("project", project);
      params.set("state", sprintStateFilter);
      const res = await fetch(`${API}/api/sprints?${params}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ sprints: SprintInfo[] }>;
    },
    staleTime: CACHE_STATIC,
  });

  const sprints = sprintsData?.sprints || [];
  const activeSprint = selectedSprintId
    ? sprints.find((s) => s.id === selectedSprintId) || sprints[0]
    : sprints[0];

  // Auto-select first sprint
  useEffect(() => {
    if (sprints.length > 0 && !selectedSprintId) {
      setSelectedSprintId(sprints[0].id);
    }
  }, [sprints, selectedSprintId]);

  const sprintId = activeSprint?.id;
  const boardId = activeSprint?.boardId;

  // Fetch sprint issues with status counts
  const { data: issuesData, isLoading: issuesLoading } = useQuery({
    queryKey: ["sprint-issues", sprintId],
    queryFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/issues`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{
        issues: SprintIssue[];
        total: number;
        statusCounts: { status: string; count: number }[];
        categoryCounts: { todo: number; inProgress: number; done: number };
      }>;
    },
    enabled: !!sprintId,
    staleTime: CACHE_LIST,
  });

  // Fetch burndown data
  const { data: burndownData } = useQuery({
    queryKey: ["sprint-burndown", sprintId, boardId],
    queryFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/burndown?board_id=${boardId}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ burndown: BurndownPoint[]; sprint: unknown }>;
    },
    enabled: !!sprintId && !!boardId,
    staleTime: CACHE_STATIC,
  });

  // Fetch velocity data
  const { data: velocityData } = useQuery({
    queryKey: ["sprint-velocity", sprintId, boardId],
    queryFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/velocity?board_id=${boardId}`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<{ velocity: VelocityEntry[] }>;
    },
    enabled: !!sprintId && !!boardId,
    staleTime: CACHE_STATIC,
  });

  // Start sprint mutation
  const startMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/start`, { method: "POST" });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["sprints"] }); setConfirmAction(null); },
  });

  // Complete sprint mutation
  const completeMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}/complete`, { method: "POST" });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["sprints"] }); setConfirmAction(null); },
  });

  // Delete sprint mutation
  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${API}/api/sprints/${sprintId}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
    onSuccess: () => { setSelectedSprintId(null); queryClient.invalidateQueries({ queryKey: ["sprints"] }); setConfirmAction(null); },
  });

  if (sprintsLoading) {
    return <LoadingSpinner message="Loading sprints…" />;
  }

  // Determine board ID for create (from first sprint or from boards query)
  const createBoardId = sprints.length > 0 ? sprints[0].boardId : 0;

  if (sprints.length === 0) {
    return (
      <div data-testid="no-active-sprint">
        <EmptyState
          icon="sprint"
          title="No active sprint"
          description="Create a new sprint, or if using OAuth, ensure your Atlassian app has Jira Software scopes enabled."
          actionLabel={createBoardId > 0 ? "Create your first sprint" : undefined}
          onAction={createBoardId > 0 ? () => setShowCreateModal(true) : undefined}
        />
        {showCreateModal && createBoardId > 0 && <CreateSprintModal boardId={createBoardId} onClose={() => setShowCreateModal(false)} />}

        {/* OAuth scope help */}
        <div className="mt-6 mx-auto max-w-lg rounded-lg border border-zinc-700 bg-zinc-900/50 p-4 text-sm">
          <h4 className="font-semibold text-zinc-200 mb-2">Using OAuth? Sprints require Jira Software scopes</h4>
          <p className="text-zinc-400 mb-3">
            If you logged in with Atlassian OAuth and don't see sprints, your app needs additional permissions.
          </p>
          <p className="text-zinc-400 mb-2">
            Go to{" "}
            <a href="https://developer.atlassian.com/console/myapps/" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">
              developer.atlassian.com/console/myapps
            </a>
            {" "}→ your app → <strong className="text-zinc-300">Permissions</strong> → <strong className="text-zinc-300">Jira Software</strong> section and enable:
          </p>
          <ul className="list-disc list-inside text-zinc-400 space-y-0.5 mb-3 ml-2">
            <li><code className="text-xs bg-zinc-800 px-1 rounded">read:board-scope:jira-software</code> — view boards</li>
            <li><code className="text-xs bg-zinc-800 px-1 rounded">read:sprint:jira-software</code> — view sprints</li>
            <li><code className="text-xs bg-zinc-800 px-1 rounded">write:sprint:jira-software</code> — manage sprints</li>
            <li><code className="text-xs bg-zinc-800 px-1 rounded">read:issue:jira-software</code> — view issues on boards</li>
            <li><code className="text-xs bg-zinc-800 px-1 rounded">read:epic:jira-software</code> — view epics</li>
          </ul>
          <p className="text-zinc-500 text-xs">After adding scopes, <strong>logout and login again</strong> to refresh your token.</p>
        </div>
      </div>
    );
  }

  const categoryCounts = issuesData?.categoryCounts || { todo: 0, inProgress: 0, done: 0 };
  const totalIssues = issuesData?.total || 0;
  const statusCounts = issuesData?.statusCounts || [];
  const burndown = burndownData?.burndown || [];
  const velocity = velocityData?.velocity || [];

  // Scope change: issues created after sprint start
  const sprintStart = activeSprint?.startDate;
  const scopeChanges = sprintStart
    ? (issuesData?.issues || []).filter((i) => i.created > sprintStart)
    : [];

  // Format dates for display
  const formatDate = (d: string) => {
    if (!d) return "—";
    try {
      return new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    } catch {
      return d;
    }
  };

  const daysRemaining = activeSprint?.endDate
    ? Math.max(0, Math.ceil((new Date(activeSprint.endDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
    : null;

  const completionPct = totalIssues > 0 ? Math.round((categoryCounts.done / totalIssues) * 100) : 0;

  const sprintState = activeSprint?.state || "";

  return (
    <div className="p-4 sm:p-6 space-y-6" data-testid="sprint-dashboard">
      {/* Sprint selector + header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-end gap-2 mb-2">
            <SearchableSelect
              value={sprintStateFilter}
              onChange={(v) => { setSprintStateFilter(v); setSelectedSprintId(null); }}
              options={[
                { value: "active,future", label: "Active & Future" },
                { value: "active", label: "Active" },
                { value: "future", label: "Future" },
                { value: "closed", label: "Closed" },
                { value: "active,future,closed", label: "All" },
              ]}
              placeholder="Sprint state..."
              ariaLabel="Filter sprint state"
            />
            {sprints.length > 1 && (
              <SearchableSelect
                value={String(selectedSprintId || "")}
                onChange={(v) => setSelectedSprintId(Number(v))}
                options={sprints.map((s) => ({ value: String(s.id), label: `${s.name} (${s.boardName}) [${s.state}]` }))}
                placeholder="Select sprint..."
                ariaLabel="Select sprint"
              />
            )}
          </div>
          <h2 className="text-xl font-bold text-zinc-100" data-testid="sprint-name">
            {activeSprint.name}
            {(() => {
              const s = activeSprint as unknown as Record<string, string>;
              const sprintProjectKey = s.projectKey || project || issuesData?.issues?.[0]?.key?.split("-")[0] || "";
              if (!sprintProjectKey || !activeSprint.boardId) return null;
              const typeKey = s.projectTypeKey || "";
              // URL depends on project type:
              // - classic software: /jira/software/c/projects/{key}/boards/{id}
              // - next-gen software: /jira/software/projects/{key}/boards/{id}
              // - business: /jira/core/projects/{key}/board
              let boardPath: string;
              if (typeKey === "business") {
                boardPath = `/jira/core/projects/${sprintProjectKey}/board`;
              } else if (typeKey === "software-classic") {
                boardPath = `/jira/software/c/projects/${sprintProjectKey}/boards/${activeSprint.boardId}`;
              } else {
                boardPath = `/jira/software/projects/${sprintProjectKey}/boards/${activeSprint.boardId}`;
              }
              return <OpenInJira path={boardPath} className="text-sm ml-2" />;
            })()}
          </h2>
          <p className="text-sm text-zinc-400 mt-1">
            {formatDate(activeSprint.startDate)} — {formatDate(activeSprint.endDate)}
            {daysRemaining !== null && (
              <span className="ml-2 text-zinc-500">({daysRemaining} days remaining)</span>
            )}
          </p>
          {activeSprint.goal && (
            <p className="text-sm text-zinc-500 mt-1 italic" data-testid="sprint-goal">Goal: {activeSprint.goal}</p>
          )}
          {/* Sprint action buttons */}
          <div className="flex flex-wrap gap-2 mt-3" data-testid="sprint-actions">
            <button onClick={() => setShowEditModal(true)} className="rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 cursor-pointer" data-testid="edit-sprint-btn" aria-label="Edit sprint">
              Edit
            </button>
            {sprintState === "future" && (
              <button onClick={() => setConfirmAction("start")} className="rounded-md bg-green-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-green-600 cursor-pointer" data-testid="start-sprint-btn" aria-label="Start sprint">
                Start Sprint
              </button>
            )}
            {sprintState === "active" && (
              <button onClick={() => setConfirmAction("complete")} className="rounded-md bg-blue-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-600 cursor-pointer" data-testid="complete-sprint-btn" aria-label="Complete sprint">
                Complete Sprint
              </button>
            )}
            <button onClick={() => setShowScopeModal(true)} className="rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 cursor-pointer" data-testid="manage-scope-btn" aria-label="Manage scope">
              Manage Scope
            </button>
            <button onClick={() => setConfirmAction("delete")} className="rounded-md border border-red-800 px-2.5 py-1 text-xs text-red-400 hover:text-red-300 hover:border-red-600 cursor-pointer" data-testid="delete-sprint-btn" aria-label="Delete sprint">
              Delete
            </button>
            <button onClick={() => setShowCreateModal(true)} className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer" data-testid="create-sprint-btn" aria-label="Create sprint">
              + New Sprint
            </button>
          </div>
        </div>
        <div className="flex gap-3 text-center">
          <div className="rounded-lg bg-zinc-900 border border-zinc-800 px-4 py-3 min-w-[80px]">
            <div className="text-2xl font-bold text-zinc-100">{totalIssues}</div>
            <div className="text-xs text-zinc-500">Total</div>
          </div>
          <div className="rounded-lg bg-zinc-900 border border-zinc-800 px-4 py-3 min-w-[80px]">
            <div className="text-2xl font-bold text-green-400">{categoryCounts.done}</div>
            <div className="text-xs text-zinc-500">Done</div>
          </div>
          <div className="rounded-lg bg-zinc-900 border border-zinc-800 px-4 py-3 min-w-[80px]">
            <div className="text-2xl font-bold text-blue-400">{categoryCounts.inProgress}</div>
            <div className="text-xs text-zinc-500">In Progress</div>
          </div>
          <div className="rounded-lg bg-zinc-900 border border-zinc-800 px-4 py-3 min-w-[80px]">
            <div className="text-2xl font-bold text-zinc-400">{categoryCounts.todo}</div>
            <div className="text-xs text-zinc-500">To Do</div>
          </div>
        </div>
      </div>

      {/* Progress bar */}
      <div>
        <div className="flex justify-between text-xs text-zinc-500 mb-1">
          <span>Progress</span>
          <span data-testid="sprint-completion">{completionPct}% complete</span>
        </div>
        <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-green-500 transition-all"
            style={{ width: `${completionPct}%` }}
          />
        </div>
      </div>

      {/* Charts grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Status breakdown pie chart */}
        <div className="rounded-lg bg-zinc-900 border border-zinc-800 p-4">
          <h3 className="text-sm font-medium text-zinc-300">Issues by Status</h3>
          <p className="text-xs text-zinc-500 mb-3">Distribution of issues across statuses. <span className="text-green-400">✓ Best:</span> mostly Done (green). <span className="text-red-400">✗ Worst:</span> mostly To Do near sprint end.</p>
          {issuesLoading ? (
            <LoadingSpinner message="Loading chart…" />
          ) : statusCounts.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <PieChart>
                <Pie
                  data={statusCounts}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  label
                >
                  {statusCounts.map((_entry, idx) => (
                    <Cell key={idx} fill={SPRINT_CHART_COLORS[idx % SPRINT_CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: "#18181b", border: "1px solid #3f3f46", borderRadius: "6px", color: "#e4e4e7" }} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-48 text-zinc-500">No data</div>
          )}
        </div>

        {/* Burndown chart */}
        <div className="rounded-lg bg-zinc-900 border border-zinc-800 p-4">
          <h3 className="text-sm font-medium text-zinc-300">Burndown Chart</h3>
          <p className="text-xs text-zinc-500 mb-3">Remaining work over time. <span className="text-green-400">✓ Best:</span> blue line follows or beats the dashed ideal line. <span className="text-red-400">✗ Worst:</span> blue line stays flat or goes up (scope creep).</p>
          {burndown.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={burndown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" />
                <XAxis dataKey="date" tick={{ fill: "#a1a1aa", fontSize: 11 }} tickFormatter={(d) => d.slice(5)} />
                <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: "#18181b", border: "1px solid #3f3f46", borderRadius: "6px", color: "#e4e4e7" }} />
                <Legend wrapperStyle={{ color: "#a1a1aa" }} />
                <Line type="monotone" dataKey="remaining" stroke="#3b82f6" strokeWidth={2} name="Remaining" dot={false} />
                <Line type="monotone" dataKey="ideal" stroke="#6b7280" strokeWidth={1} strokeDasharray="5 5" name="Ideal" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-48 text-zinc-500">No burndown data</div>
          )}
        </div>

        {/* Velocity chart */}
        <div className="rounded-lg bg-zinc-900 border border-zinc-800 p-4">
          <h3 className="text-sm font-medium text-zinc-300">Velocity Chart</h3>
          <p className="text-xs text-zinc-500 mb-3">Issues completed per sprint. <span className="text-green-400">✓ Best:</span> steady or increasing bars. <span className="text-red-400">✗ Worst:</span> declining bars or zero completions.</p>
          {velocity.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={velocity}>
                <CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" />
                <XAxis dataKey="sprintName" tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: "#18181b", border: "1px solid #3f3f46", borderRadius: "6px", color: "#e4e4e7" }} />
                <Legend wrapperStyle={{ color: "#a1a1aa" }} />
                <Bar dataKey="committedPoints" fill="#6b7280" name="Committed" />
                <Bar dataKey="completedPoints" fill="#22c55e" name="Completed" />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-48 text-zinc-500">No velocity data</div>
          )}
        </div>

        {/* Scope change tracking */}
        <div className="rounded-lg bg-zinc-900 border border-zinc-800 p-4">
          <h3 className="text-sm font-medium text-zinc-300">
            Scope Changes
            {scopeChanges.length > 0 && (
              <span className="ml-2 rounded-full bg-yellow-600 px-2 py-0.5 text-xs font-medium text-white" data-testid="scope-change-count">
                +{scopeChanges.length}
              </span>
            )}
          </h3>
          <p className="text-xs text-zinc-500 mb-3">Issues added after sprint start. <span className="text-green-400">✓ Best:</span> no changes (on track). <span className="text-red-400">✗ Worst:</span> many additions mid-sprint (scope creep).</p>
          {scopeChanges.length > 0 ? (
            <div className="space-y-2 max-h-[230px] overflow-y-auto">
              {scopeChanges.map((issue) => (
                <div key={issue.key} className="flex items-center gap-2 text-sm rounded-md bg-zinc-800 px-3 py-2">
                  <button onClick={() => onSelectIssue?.(issue.key)} className="font-mono text-xs text-blue-400 hover:text-blue-300 hover:underline cursor-pointer">{issue.key}</button>
                  <span className="text-zinc-300 truncate flex-1">{issue.summary}</span>
                  <StatusBadge status={issue.status} />
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center h-48 text-zinc-500" data-testid="no-scope-changes">
              No scope changes — sprint is on track
            </div>
          )}
        </div>
      </div>

      {/* Modals */}
      {showCreateModal && boardId && <CreateSprintModal boardId={boardId} onClose={() => setShowCreateModal(false)} />}
      {showEditModal && activeSprint && <EditSprintModal sprint={activeSprint} onClose={() => setShowEditModal(false)} />}
      {showScopeModal && sprintId && <ManageSprintScopeModal sprintId={sprintId} currentIssues={issuesData?.issues || []} onClose={() => setShowScopeModal(false)} onSelectIssue={onSelectIssue} />}
      {confirmAction === "start" && (
        <ConfirmDialog title="Start Sprint" message={`Start "${activeSprint.name}"? This will make the sprint active.`} confirmLabel="Start Sprint" confirmColor="bg-green-700 hover:bg-green-600" onConfirm={() => startMutation.mutate()} onCancel={() => setConfirmAction(null)} isPending={startMutation.isPending} />
      )}
      {confirmAction === "complete" && (
        <ConfirmDialog title="Complete Sprint" message={`Complete "${activeSprint.name}"? Incomplete issues will be moved to the backlog.`} confirmLabel="Complete Sprint" onConfirm={() => completeMutation.mutate()} onCancel={() => setConfirmAction(null)} isPending={completeMutation.isPending} />
      )}
      {confirmAction === "delete" && (
        <ConfirmDialog title="Delete Sprint" message={`Delete "${activeSprint.name}"? Issues will be moved back to the backlog. This cannot be undone.`} confirmLabel="Delete Sprint" confirmColor="bg-red-700 hover:bg-red-600" onConfirm={() => deleteMutation.mutate()} onCancel={() => setConfirmAction(null)} isPending={deleteMutation.isPending} />
      )}
    </div>
  );
}
