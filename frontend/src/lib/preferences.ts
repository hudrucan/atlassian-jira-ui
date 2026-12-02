import { useCallback, useSyncExternalStore } from "react";

/* Small on/off preferences kept in this browser, shared live by every component that reads them. */

const EVENT = "taskara-preference";

function read(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw === "true";
  } catch {
    return fallback; // private mode or blocked storage
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange); // other tabs
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useBooleanPreference(key: string, fallback: boolean): [boolean, (on: boolean) => void] {
  const value = useSyncExternalStore(subscribe, () => read(key, fallback), () => fallback);
  const set = useCallback((on: boolean) => {
    try {
      localStorage.setItem(key, String(on));
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new Event(EVENT));
  }, [key]);
  return [value, set];
}

/** Agent runs: the automation bot's reports as steps and a timeline. Off unless turned on in Settings. */
export const AGENT_RUNS_KEY = "taskara-agent-runs";
export const useAgentRunsEnabled = () => useBooleanPreference(AGENT_RUNS_KEY, false);
