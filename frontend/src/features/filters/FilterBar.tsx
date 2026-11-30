import { useEffect, useRef, useState } from "react";
import { FILTER_SLOT_CLASS, SearchableSelect } from "../../components/ui/SearchableSelect";
import { ASSIGNEE_ME, ASSIGNEE_UNASSIGNED } from "../../lib/storage";
import type { Filters, Issue } from "../../types";

/* ── End SearchableSelect ────────────────────────────────────────── */

export function FilterBar({
  filters,
  onChange,
  issues,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  issues: Issue[];
}) {
  const statuses = [...new Set(issues.map((i) => i.status?.name).filter(Boolean))].sort();
  const types = [...new Set(issues.map((i) => i.type?.name).filter(Boolean))].sort();
  // Remember everyone seen so far, so picking one person doesn't shrink the list to just them.
  const seenAssignees = useRef(new Set<string>());
  for (const i of issues) if (i.assignee?.displayName) seenAssignees.current.add(i.assignee.displayName);
  const assignees = [...seenAssignees.current].sort();
  const assigneeOptions = [
    { value: ASSIGNEE_ME, label: "Me" },
    { value: ASSIGNEE_UNASSIGNED, label: "Unassigned" },
    ...assignees.map((a) => ({ value: a, label: a })),
  ];

  const hasFilters = filters.status || filters.type || filters.assignee;
  const activeCount = [filters.status, filters.type, filters.assignee].filter(Boolean).length;

  // Phones: type/status/assignee live in a "Filters" popover; the project picker stays separate.
  const [popoverOpen, setPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!popoverOpen) return;
    const close = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) setPopoverOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [popoverOpen]);

  const selects = (slotClass: string) => (
    <>
      <SearchableSelect
        ariaLabel="Filter by type"
        className={slotClass}
        value={filters.type}
        onChange={(v) => onChange({ ...filters, type: v })}
        options={types.map((t) => ({ value: t!, label: t! }))}
        placeholder="All Types"
      />
      <SearchableSelect
        ariaLabel="Filter by status"
        className={slotClass}
        value={filters.status}
        onChange={(v) => onChange({ ...filters, status: v })}
        options={statuses.map((s) => ({ value: s!, label: s! }))}
        placeholder="All Statuses"
      />
      <SearchableSelect
        ariaLabel="Filter by assignee"
        className={slotClass}
        value={filters.assignee}
        onChange={(v) => onChange({ ...filters, assignee: v })}
        options={assigneeOptions}
        placeholder="All Assignees"
      />
    </>
  );

  return (
    <>
      {/* sm+: inline in the row */}
      <div className="hidden sm:contents">{selects(FILTER_SLOT_CLASS)}</div>
      {/* phones: one "Filters" button + popover (rendered only while open) */}
      <div className="relative shrink-0 sm:hidden" ref={popoverRef}>
        <button
          type="button"
          onClick={() => setPopoverOpen((o) => !o)}
          className={`inline-flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-sm transition-colors cursor-pointer ${activeCount ? "border-blue-600 bg-blue-600/10 text-blue-300" : "border-zinc-700 bg-zinc-900 text-zinc-300"}`}
          aria-label="Filters"
          aria-expanded={popoverOpen}
        >
          <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
            <path d="M3 6h18M6 12h12M10 18h4" />
          </svg>
          Filters
          {activeCount > 0 && <span className="rounded-full bg-blue-600 px-1.5 text-[10px] leading-4 text-white">{activeCount}</span>}
        </button>
        {popoverOpen && (
          // fixed + left/right insets: full phone width with a gutter; top stays at its natural spot under the button
          <div className="fixed left-4 right-4 z-50 mt-1 flex flex-col gap-2 rounded-md border border-zinc-700 bg-zinc-900 p-2 shadow-xl" data-testid="filters-popover">
            {selects("w-full")}
          </div>
        )}
      </div>
      {hasFilters && (
        <button
          onClick={() => onChange({ status: "", type: "", assignee: "" })}
          className="shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
          title="Clear filters"
        >
          <span className="lg:hidden" aria-hidden="true">✕</span>
          <span className="hidden lg:inline">Clear filters</span>
        </button>
      )}
    </>
  );
}
