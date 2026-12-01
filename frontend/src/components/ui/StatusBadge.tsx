import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { API, CACHE_STATIC } from "../../lib/api";
import type { JiraPriority } from "../../types";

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

/** Background/text classes for a status (badges and the issue panel's status picker). */
export function statusColor(status: string | undefined, category?: string): string {
  return (status && NAME_BADGE[status]) || (category && CATEGORY_BADGE[category]) || "bg-zinc-700 text-zinc-300";
}

export function StatusBadge({ status, category }: { status: string; category?: string }) {
  const color = statusColor(status, category);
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

/** Optical nudge (px). Priority icons are geometrically centred, but next to a round avatar photo
 *  (whose visual weight sits low) they read high, so they move down 1px; Jira's down-chevrons
 *  (Low, Lowest) already read low and stay put. */
const priorityNudge = (priority: string) => (priority === "Low" || priority === "Lowest" ? 0 : 1);

/** Jira's own icon for the priority (incl. custom ones like P0–P3), proxied by the backend;
 *  a colour dot while priorities load or when there is no icon. */
export function PriorityIcon({ priority }: { priority: string }) {
  const { data: priorities } = useQuery({
    queryKey: ["priorities"],
    queryFn: async () => {
      const res = await fetch(`${API}/api/priorities`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<JiraPriority[]>;
    },
    staleTime: CACHE_STATIC,
  });
  const [broken, setBroken] = useState(false);
  const match = priorities?.find((p) => p.name === priority);
  const label = `Priority: ${priority || "None"}`;
  if (match?.iconUrl && !broken) {
    return (
      <img
        src={`${API}/api/priorities/${match.id}/icon`}
        alt={label}
        title={priority}
        className="h-4 w-4 shrink-0"
        style={priorityNudge(priority) ? { transform: `translateY(${priorityNudge(priority)}px)` } : undefined}
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={label}
      title={priority || "No priority"}
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[priority] ?? "bg-zinc-600"}`}
    />
  );
}

/** Jira's icon for the issue type (Epic, Story, Bug, …), proxied by the backend since custom type
 *  avatars need auth. Renders nothing when the type has no id or the icon can't load. */
export function IssueTypeIcon({ type }: { type?: { id?: string; name: string } | null }) {
  const [broken, setBroken] = useState(false);
  if (!type?.id || broken) return null;
  return (
    <img
      src={`${API}/api/issuetypes/${type.id}/icon`}
      alt=""
      title={type.name}
      className="h-4 w-4 shrink-0"
      onError={() => setBroken(true)}
      data-testid="issue-type-icon"
    />
  );
}
