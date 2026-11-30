export interface SprintInfo {
  id: number;
  name: string;
  state: string;
  startDate: string;
  endDate: string;
  goal: string;
  boardId: number;
  boardName: string;
}

export interface SprintIssue {
  id: string;
  key: string;
  summary: string;
  status: string;
  statusCategory: string;
  priority: string;
  assignee: string;
  type: string;
  storyPoints: number | null;
  created: string;
}

export interface BurndownPoint {
  date: string;
  remaining: number;
  ideal: number;
}

export interface VelocityEntry {
  sprintId: number;
  sprintName: string;
  state: string;
  committedPoints: number;
  completedPoints: number;
  committedCount: number;
  completedCount: number;
}

export const SPRINT_CHART_COLORS = ["#3b82f6", "#22c55e", "#eab308", "#ef4444", "#a855f7", "#06b6d4", "#f97316", "#ec4899"];
