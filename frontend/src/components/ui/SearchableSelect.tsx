import { useEffect, useRef, useState } from "react";

/** A filter dropdown in the header row: as wide as its label (capped, truncating), on every screen.
 *  Pair with the `fit` prop. */
export const FILTER_SLOT_CLASS = "min-w-0 max-w-[16rem]";

export const FILTER_SELECT_CLASS =
  "w-full lg:w-auto rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none";

const TONED_SELECT_CLASS =
  "w-full lg:w-auto rounded-md border border-transparent px-2.5 py-1.5 text-sm font-medium focus:border-blue-500 focus:outline-none";

/* ── SearchableSelect ─────────────────────────────────────────────── */
export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Select...",
  className = "",
  fit = false,
  ariaLabel,
  disabled = false,
  id,
  autoOpen = false,
  clearable = true,
  searchable,
  displayLabel,
  onSearch,
  loading = false,
  tone,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  className?: string;
  /** Size the button to its label (within the slot) instead of filling it. */
  fit?: boolean;
  ariaLabel?: string;
  disabled?: boolean;
  id?: string;
  autoOpen?: boolean;
  /** Offer the placeholder as a "no value" option (filters). Off for pickers that always have a value. */
  clearable?: boolean;
  /** Show the search box; default: only for lists longer than 8. */
  searchable?: boolean;
  /** Button text instead of the selected option's label (e.g. the current status above its transitions). */
  displayLabel?: string;
  /** Server-side search: called as the user types (options are then shown as given, not filtered here). */
  onSearch?: (query: string) => void;
  /** While a server-side search is running. */
  loading?: boolean;
  /** Colour classes (bg/text) for the button instead of the neutral field look, e.g. a status. */
  tone?: string;
}) {
  const showSearch = searchable ?? (!!onSearch || options.length > 8);
  const [open, setOpen] = useState(autoOpen);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [highlightIdx, setHighlightIdx] = useState(-1);

  const filtered = search && !onSearch
    ? options.filter((o) => o.label.toLowerCase().includes(search.toLowerCase()))
    : options;
  const updateSearch = (q: string) => {
    setSearch(q);
    onSearch?.(q);
  };

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        updateSearch("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // Scroll highlighted item into view
  useEffect(() => {
    if (highlightIdx >= 0 && listRef.current) {
      const item = listRef.current.children[highlightIdx] as HTMLElement | undefined;
      item?.scrollIntoView({ block: "nearest" });
    }
  }, [highlightIdx]);

  const selectedLabel = displayLabel ?? (value
    ? options.find((o) => o.value === value)?.label || value
    : placeholder);
  const muted = !value && !displayLabel;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // While the list is open it owns the keyboard: Escape closes the list, not the issue panel.
    if (open) e.stopPropagation();
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => inputRef.current?.focus(), 0);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && highlightIdx >= 0 && filtered[highlightIdx]) {
      e.preventDefault();
      onChange(filtered[highlightIdx].value);
      setOpen(false);
      updateSearch("");
      setHighlightIdx(-1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      updateSearch("");
      setHighlightIdx(-1);
    }
  };

  const selectOption = (val: string) => {
    onChange(val);
    setOpen(false);
    updateSearch("");
    setHighlightIdx(-1);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`} onKeyDown={handleKeyDown}>
      <button
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            setOpen(!open);
            if (!open) setTimeout(() => inputRef.current?.focus(), 0);
          }
        }}
        className={`${tone ? `${TONED_SELECT_CLASS} ${tone}` : FILTER_SELECT_CLASS} ${fit ? "w-auto max-w-full" : className.includes("w-full") ? "w-full" : "w-full lg:w-auto"} flex items-center justify-between gap-1 text-left ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
      >
        <span className={`min-w-0 truncate ${tone ? "" : muted ? "text-zinc-400" : "text-zinc-200"}`} title={selectedLabel}>{selectedLabel}</span>
        <svg className={`h-3.5 w-3.5 shrink-0 ${tone ? "opacity-80" : "text-zinc-400"}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={open ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"} />
        </svg>
      </button>
      {open && (
        <div className="absolute z-50 mt-1 w-full min-w-[200px] rounded-md border border-zinc-700 bg-zinc-900 shadow-lg">
          {showSearch && (
          <div className="p-1.5">
            <input
              ref={inputRef}
              type="text"
              value={search}
              onChange={(e) => { updateSearch(e.target.value); setHighlightIdx(0); }}
              placeholder="Search..."
              className="w-full rounded border border-zinc-600 bg-zinc-800 px-2 py-1 text-sm text-zinc-200 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
              aria-label="Search options"
            />
          </div>
          )}
          <ul
            ref={listRef}
            role="listbox"
            className="max-h-60 overflow-y-auto py-1"
          >
            {clearable && (
            <li
              role="option"
              aria-selected={value === ""}
              onClick={() => selectOption("")}
              className={`cursor-pointer px-3 py-1.5 text-sm ${
                value === "" ? "bg-blue-600 text-white" : "text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {placeholder}
            </li>
            )}
            {filtered.map((o, i) => (
              <li
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                onClick={() => selectOption(o.value)}
                className={`cursor-pointer px-3 py-1.5 text-sm ${
                  o.value === value
                    ? "bg-blue-600 text-white"
                    : i === highlightIdx
                      ? "bg-zinc-800 text-zinc-200"
                      : "text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                {o.label}
              </li>
            ))}
            {filtered.length === 0 && (
              <li className="px-3 py-2 text-sm text-zinc-500 italic">{loading ? "Searching…" : "No matches"}</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
