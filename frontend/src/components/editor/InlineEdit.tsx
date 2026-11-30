import { useCallback, useEffect, useRef, useState } from "react";
import { SearchableSelect } from "../ui/SearchableSelect";
import { API } from "../../lib/api";

/* ── Inline Edit Components ── */

export function InlineEditText({
  value,
  onSave,
  label,
  multiline,
}: {
  value: string;
  onSave: (v: string) => void;
  label: string;
  multiline?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing) {
      setDraft(value);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [editing, value]);

  const save = () => {
    if (draft.trim() && draft !== value) onSave(draft.trim());
    setEditing(false);
  };

  const cancel = () => {
    setDraft(value);
    setEditing(false);
  };

  if (!editing) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="w-full text-left rounded px-1 -mx-1 hover:bg-zinc-800 transition-colors cursor-pointer"
        aria-label={`Edit ${label}`}
        title={`Click to edit ${label}`}
      >
        {value || <span className="text-zinc-600 italic">None</span>}
      </button>
    );
  }

  if (multiline) {
    return (
      <textarea
        ref={inputRef as React.RefObject<HTMLTextAreaElement>}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancel();
        }}
        aria-label={label}
        className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none resize-y min-h-[80px]"
        rows={4}
      />
    );
  }

  return (
    <input
      ref={inputRef as React.RefObject<HTMLInputElement>}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") save();
        if (e.key === "Escape") cancel();
      }}
      aria-label={label}
      className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
    />
  );
}

export type SelectOption = string | { value: string; label: string };

export function InlineEditSelect({
  value,
  displayValue,
  options,
  onSave,
  label,
  placeholder,
  onSearch,
  loading,
}: {
  value: string;
  displayValue?: string;
  options: SelectOption[];
  onSave: (v: string) => void;
  label: string;
  placeholder?: string;
  /** Server-side search (see SearchableSelect). */
  onSearch?: (query: string) => void;
  loading?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const shownValue = displayValue || value;
  const normalizedOptions = options.map((o) =>
    typeof o === "string" ? { value: o, label: o } : o
  );

  // Close on outside click
  useEffect(() => {
    if (!editing) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setEditing(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [editing]);

  if (!editing) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="w-full text-left rounded px-1 -mx-1 hover:bg-zinc-800 transition-colors cursor-pointer"
        aria-label={`Edit ${label}`}
        title={`Click to edit ${label}`}
      >
        {shownValue || <span className="text-zinc-600 italic">None</span>}
      </button>
    );
  }

  return (
    <div ref={containerRef}>
      <SearchableSelect
        value={value}
        onChange={(v) => {
          onSave(v);
          setEditing(false);
        }}
        options={normalizedOptions}
        placeholder={placeholder || "Select..."}
        ariaLabel={label}
        autoOpen
        onSearch={onSearch}
        loading={loading}
        // The current value may not be among the (searched) options: keep showing its name.
        displayLabel={displayValue || undefined}
      />
    </div>
  );
}

export function InlineEditDate({
  value,
  onSave,
  label,
}: {
  value: string | null;
  onSave: (v: string | null) => void;
  label: string;
}) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) setTimeout(() => inputRef.current?.focus(), 0);
  }, [editing]);

  const formatDisplay = (d: string | null) => {
    if (!d) return "—";
    return d.substring(0, 10);
  };

  if (!editing) {
    return (
      <button
        onClick={() => setEditing(true)}
        className="w-full text-left rounded px-1 -mx-1 hover:bg-zinc-800 transition-colors cursor-pointer text-zinc-300"
        aria-label={`Edit ${label}`}
        title={`Click to edit ${label}`}
      >
        {formatDisplay(value)}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <input
        ref={inputRef}
        type="date"
        value={value?.substring(0, 10) || ""}
        onChange={(e) => {
          const newVal = e.target.value || null;
          onSave(newVal);
          setEditing(false);
        }}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setEditing(false);
        }}
        aria-label={label}
        className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
      />
      {value && (
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onSave(null);
            setEditing(false);
          }}
          className="rounded px-1.5 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer"
          aria-label="Clear due date"
          title="Clear date"
        >
          ✕
        </button>
      )}
    </div>
  );
}

export function InlineEditLabels({
  labels,
  onSave,
}: {
  labels: string[];
  onSave: (labels: string[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLUListElement>(null);
  const allLabelsRef = useRef<string[]>([]);
  const fetchedRef = useRef(false);

  const fetchLabels = useCallback(async () => {
    if (fetchedRef.current) return;
    try {
      const res = await fetch(`${API}/api/labels`);
      if (res.ok) {
        allLabelsRef.current = await res.json();
        fetchedRef.current = true;
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (adding) {
      fetchLabels();
      setTimeout(() => inputRef.current?.focus(), 0);
    } else {
      setInput("");
      setSuggestions([]);
      setHighlightIdx(-1);
    }
  }, [adding, fetchLabels]);

  useEffect(() => {
    if (!input.trim()) {
      setSuggestions([]);
      setHighlightIdx(-1);
      return;
    }
    const q = input.toLowerCase();
    const filtered = allLabelsRef.current
      .filter((l) => l.toLowerCase().includes(q) && !labels.includes(l))
      .slice(0, 8);
    setSuggestions(filtered);
    setHighlightIdx(-1);
  }, [input, labels]);

  const addLabel = (label: string) => {
    const trimmed = label.trim();
    if (!trimmed || labels.includes(trimmed)) return;
    onSave([...labels, trimmed]);
    setInput("");
    setSuggestions([]);
    setHighlightIdx(-1);
    inputRef.current?.focus();
  };

  const removeLabel = (label: string) => {
    onSave(labels.filter((l) => l !== label));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setAdding(false);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (highlightIdx >= 0 && highlightIdx < suggestions.length) {
        addLabel(suggestions[highlightIdx]);
      } else if (input.trim()) {
        addLabel(input);
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(i + 1, suggestions.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(i - 1, 0));
    }
  };

  return (
    <div>
      <div className="flex flex-wrap gap-1 items-center">
        {labels.length > 0 ? labels.map((l) => (
          <span key={l} className="inline-flex items-center gap-0.5 rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">
            {l}
            <button
              onClick={() => removeLabel(l)}
              className="ml-0.5 text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
              aria-label={`Remove label ${l}`}
              title={`Remove ${l}`}
            >
              ✕
            </button>
          </span>
        )) : !adding && <span className="text-zinc-600">None</span>}
        {!adding && (
          <button
            onClick={() => setAdding(true)}
            className="rounded-full bg-zinc-800 hover:bg-zinc-700 px-1.5 py-0.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
            aria-label="Add label"
            title="Add label"
          >
            +
          </button>
        )}
      </div>
      {adding && (
        <div className="relative mt-1">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={(e) => {
              if (dropdownRef.current?.contains(e.relatedTarget as Node)) return;
              setTimeout(() => setAdding(false), 150);
            }}
            placeholder="Type a label…"
            aria-label="Label input"
            className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
          />
          {suggestions.length > 0 && (
            <ul
              ref={dropdownRef}
              role="listbox"
              aria-label="Label suggestions"
              className="absolute z-50 mt-0.5 w-full max-h-40 overflow-auto rounded border border-zinc-700 bg-zinc-900 shadow-lg"
            >
              {suggestions.map((s, i) => (
                <li
                  key={s}
                  role="option"
                  aria-selected={i === highlightIdx}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => addLabel(s)}
                  className={`cursor-pointer px-2 py-1 text-sm ${i === highlightIdx ? "bg-blue-600 text-white" : "text-zinc-300 hover:bg-zinc-800"}`}
                >
                  {s}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
