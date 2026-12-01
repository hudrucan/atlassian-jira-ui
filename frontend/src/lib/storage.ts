import { useEffect, useState } from "react";
import type { Filters } from "../types";

/**
 * useState that survives a page refresh (this browser only). Values that fail `isValid` — corrupt,
 * or written by an older version — are ignored, and blocked storage just means no persistence.
 */
/** `override` (e.g. from the URL) wins over the stored value on first render. */
export function usePersistentState<T>(key: string, initial: T, isValid: (v: unknown) => boolean, override?: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    if (override !== undefined) return override;
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw);
        if (isValid(parsed)) return parsed as T;
      }
    } catch {
      /* private mode, quota or bad JSON — fall back to the default */
    }
    return initial;
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  }, [key, value]);
  return [value, setValue];
}

export const isString = (v: unknown): v is string => typeof v === "string";

/** Assignee filter values the backend maps to JQL (currentUser() / assignee is EMPTY). */
export const ASSIGNEE_ME = "me";

export const ASSIGNEE_UNASSIGNED = "__unassigned__";

export const isFilters = (v: unknown): v is Filters =>
  !!v && typeof v === "object" && ["status", "type", "assignee"].every((k) => isString((v as Record<string, unknown>)[k]));
