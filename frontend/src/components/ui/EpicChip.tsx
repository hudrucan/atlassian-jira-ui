import type { RelatedIssue } from "../../types";

/* Epic colours as set in Jira ("Issue color"): its colour names mapped to a chip per theme.
 * Classes are written out in full so Tailwind keeps them. Unset or unknown colours use the
 * default (purple, like before). "dark_*" is Jira's deeper shade of the same hue. */
const EPIC_COLORS: Record<string, string> = {
  purple: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300",
  dark_purple: "bg-violet-200 text-violet-900 dark:bg-violet-500/30 dark:text-violet-200",
  blue: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300",
  dark_blue: "bg-blue-200 text-blue-900 dark:bg-blue-500/30 dark:text-blue-200",
  green: "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
  dark_green: "bg-green-200 text-green-900 dark:bg-green-500/30 dark:text-green-200",
  teal: "bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300",
  dark_teal: "bg-teal-200 text-teal-900 dark:bg-teal-500/30 dark:text-teal-200",
  yellow: "bg-yellow-100 text-yellow-800 dark:bg-yellow-500/15 dark:text-yellow-300",
  dark_yellow: "bg-yellow-200 text-yellow-900 dark:bg-yellow-500/30 dark:text-yellow-200",
  orange: "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300",
  dark_orange: "bg-orange-200 text-orange-900 dark:bg-orange-500/30 dark:text-orange-200",
  grey: "bg-zinc-100 text-zinc-800 dark:bg-zinc-500/15 dark:text-zinc-300",
  dark_grey: "bg-zinc-200 text-zinc-900 dark:bg-zinc-500/30 dark:text-zinc-200",
  magenta: "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-500/15 dark:text-fuchsia-300",
  dark_magenta: "bg-fuchsia-200 text-fuchsia-900 dark:bg-fuchsia-500/30 dark:text-fuchsia-200",
  red: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
  dark_red: "bg-red-200 text-red-900 dark:bg-red-500/30 dark:text-red-200",
  lime: "bg-lime-100 text-lime-800 dark:bg-lime-500/15 dark:text-lime-300",
  dark_lime: "bg-lime-200 text-lime-900 dark:bg-lime-500/30 dark:text-lime-200",
};
const DEFAULT = EPIC_COLORS.purple;

export function epicChipClass(color?: string | null): string {
  return (color && EPIC_COLORS[color]) || DEFAULT;
}

/** The parent (epic) of an issue as a small coloured chip. */
export function EpicChip({ parent, className = "" }: { parent: RelatedIssue; className?: string }) {
  return (
    <span
      className={`inline-block max-w-full truncate rounded px-1.5 py-0.5 text-[11px] ${epicChipClass(parent.color)} ${className}`}
      title={`${parent.key} · ${parent.summary}`}
      data-testid="card-parent"
      data-color={parent.color || undefined}
    >
      {parent.summary || parent.key}
    </span>
  );
}
