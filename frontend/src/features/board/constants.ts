import type { StatusCategory } from "../../types";

export type SwimlaneSetting = "none" | "assignee" | "priority";

export const CATEGORY_LABELS: Record<StatusCategory, string> = {
  new: "To Do",
  indeterminate: "In Progress",
  done: "Done",
};

/** Status-category dot shown in board column headers. */
export const CATEGORY_COLORS: Record<StatusCategory, string> = {
  new: "bg-zinc-500",
  indeterminate: "bg-blue-500",
  done: "bg-green-500",
};

export const CATEGORY_ORDER: StatusCategory[] = ["new", "indeterminate", "done"];
