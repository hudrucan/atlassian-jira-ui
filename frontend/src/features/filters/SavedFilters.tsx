import { useEffect, useRef, useState } from "react";
import type { SavedFilter } from "../../types";

export const SAVED_FILTERS_KEY = "jira-ui-saved-filters";

export function loadSavedFilters(): SavedFilter[] {
  try {
    const stored = localStorage.getItem(SAVED_FILTERS_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

export function persistSavedFilters(filters: SavedFilter[]) {
  localStorage.setItem(SAVED_FILTERS_KEY, JSON.stringify(filters));
}

/* ── Saved Filters ── */

export function SavedFiltersDropdown({
  savedFilters,
  onApply,
  onSave,
  onRename,
  onDelete,
  hasActiveFilters,
}: {
  savedFilters: SavedFilter[];
  onApply: (sf: SavedFilter) => void;
  onSave: () => void;
  onRename: (id: string, newName: string) => void;
  onDelete: (id: string) => void;
  hasActiveFilters: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
        setEditingId(null);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const startEdit = (sf: SavedFilter) => {
    setEditingId(sf.id);
    setEditName(sf.name);
  };

  const submitEdit = () => {
    if (editingId && editName.trim()) {
      onRename(editingId, editName.trim());
      setEditingId(null);
    }
  };

  return (
    <div className="relative shrink-0" ref={dropdownRef}>
      <div className="flex gap-2">
        {/* Menu trigger: styled like the filter dropdowns next to it */}
        <button
          onClick={() => setOpen(!open)}
          className="inline-flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-900 px-2.5 text-sm text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100 cursor-pointer"
          aria-label="Saved filters"
          aria-expanded={open}
          title="Saved filters"
        >
          <svg className="h-3.5 w-3.5 shrink-0 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 3h12v18l-6-4-6 4z" />
          </svg>
          <span className="hidden sm:inline">Saved</span>
          {savedFilters.length > 0 && (
            <span className="rounded-full bg-zinc-700 px-1.5 text-[10px] leading-4 text-zinc-200">{savedFilters.length}</span>
          )}
          <svg className="h-3.5 w-3.5 shrink-0 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={open ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
          </svg>
        </button>
        {/* Action: only when there is something to save; visually distinct from the menu */}
        {hasActiveFilters && (
          <button
            onClick={onSave}
            className="inline-flex h-[34px] items-center gap-1.5 whitespace-nowrap rounded-md border border-dashed border-blue-500/60 px-2.5 text-sm text-blue-400 transition-colors hover:border-blue-400 hover:bg-blue-500/10 hover:text-blue-300 cursor-pointer"
            aria-label="Save current filter"
            title="Save current filter combination"
          >
            <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span className="hidden sm:inline">Save filter</span>
          </button>
        )}
      </div>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-64 rounded-md border border-zinc-700 bg-zinc-900 shadow-lg" role="listbox" aria-label="Saved filters list">
          {savedFilters.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-zinc-500">
              No saved filters yet.{" "}
              {hasActiveFilters ? "Use \"Save Filter\" to save current filters." : "Apply some filters first."}
            </div>
          ) : (
            <ul className="max-h-60 overflow-y-auto py-1">
              {savedFilters.map((sf) => (
                <li key={sf.id} className="group flex items-center gap-1 px-2 py-1.5 hover:bg-zinc-800">
                  {editingId === sf.id ? (
                    <form
                      className="flex flex-1 gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitEdit();
                      }}
                    >
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="flex-1 rounded border border-zinc-600 bg-zinc-800 px-1.5 py-0.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
                        aria-label="Rename filter"
                        autoFocus
                      />
                      <button type="submit" className="text-xs text-green-400 hover:text-green-300" aria-label="Confirm rename">✓</button>
                      <button type="button" onClick={() => setEditingId(null)} className="text-xs text-zinc-500 hover:text-zinc-300" aria-label="Cancel rename">✕</button>
                    </form>
                  ) : (
                    <>
                      <button
                        className="flex-1 truncate text-left text-xs text-zinc-300 hover:text-white"
                        onClick={() => {
                          onApply(sf);
                          setOpen(false);
                        }}
                        role="option"
                        aria-label={`Apply filter ${sf.name}`}
                      >
                        <span className="font-medium">{sf.name}</span>
                        <span className="ml-1.5 text-zinc-600">
                          {[sf.project, sf.filters.type, sf.filters.status, sf.filters.assignee].filter(Boolean).join(", ")}
                        </span>
                      </button>
                      <button
                        onClick={() => startEdit(sf)}
                        className="invisible text-xs text-zinc-500 hover:text-zinc-300 group-hover:visible"
                        aria-label={`Edit filter ${sf.name}`}
                        title="Rename"
                      >
                        ✎
                      </button>
                      <button
                        onClick={() => onDelete(sf.id)}
                        className="invisible text-xs text-zinc-500 hover:text-red-400 group-hover:visible"
                        aria-label={`Delete filter ${sf.name}`}
                        title="Delete"
                      >
                        ✕
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
