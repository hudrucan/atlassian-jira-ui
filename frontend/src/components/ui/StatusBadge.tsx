/** Colour by Jira status category (new / indeterminate / done), so custom names like
 *  "Closed" or "Released" still read as done; "In Review" keeps its own colour. */
const CATEGORY_BADGE: Record<string, string> = {
  new: "bg-zinc-700 text-zinc-200",
  indeterminate: "bg-blue-600 text-white",
  done: "bg-green-600 text-white",
};
const NAME_BADGE: Record<string, string> = {
  "To Do": CATEGORY_BADGE.new,
  "In Progress": CATEGORY_BADGE.indeterminate,
  "In Review": "bg-purple-600 text-white",
  Done: CATEGORY_BADGE.done,
};

export function StatusBadge({ status, category }: { status: string; category?: string }) {
  const color = NAME_BADGE[status] || (category && CATEGORY_BADGE[category]) || "bg-zinc-700 text-zinc-300";
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${color}`}
    >
      {status}
    </span>
  );
}

export const PRIORITY_DOT: Record<string, string> = {
  Highest: "bg-red-500",
  High: "bg-orange-500",
  Medium: "bg-yellow-500",
  Low: "bg-blue-500",
  Lowest: "bg-zinc-500",
};

/** Small colour dot (emoji circles rendered oversized and off-palette). */
export function PriorityIcon({ priority }: { priority: string }) {
  return (
    <span
      role="img"
      aria-label={`Priority: ${priority || "None"}`}
      title={priority || "No priority"}
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[priority] ?? "bg-zinc-600"}`}
    />
  );
}
