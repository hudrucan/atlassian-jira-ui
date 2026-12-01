import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { API } from "../../lib/api";
import type { NotificationEvent } from "../../types";

/* ── Notification read state ──
 * Kept by the backend so every device agrees: everything at/before `before` is read, plus
 * individually opened ids. Changes apply locally at once and are sent to the server, which only
 * ever adds (so two devices can't undo each other).
 */

export interface ReadState {
  before: number;
  ids: string[];
}

export const READ_STATE_KEY = ["notifications-read"] as const;
/** Where read state lived before it moved to the backend; migrated once, then removed. */
export const LEGACY_READ_KEY = "jira-ui-notifications-read";
const MAX_READ_IDS = 500;
// Until the server answers, treat everything as read so the badge doesn't flash.
const ALL_READ: ReadState = { before: Number.MAX_SAFE_INTEGER, ids: [] };

export const isRead = (e: Pick<NotificationEvent, "id" | "epochMs">, read: ReadState) =>
  e.epochMs <= read.before || read.ids.includes(e.id);

const isReadState = (v: unknown): v is ReadState =>
  !!v && typeof v === "object" && typeof (v as ReadState).before === "number" && Array.isArray((v as ReadState).ids);

async function post(path: string, body: unknown): Promise<ReadState> {
  const res = await fetch(`${API}/api/notifications/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

export function useReadState() {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: READ_STATE_KEY,
    queryFn: async () => {
      const res = await fetch(`${API}/api/notifications/read`);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json() as Promise<ReadState>;
    },
    staleTime: 30_000,
  });

  const apply = useCallback((update: (r: ReadState) => ReadState, send: () => Promise<ReadState>) => {
    const current = queryClient.getQueryData<ReadState>(READ_STATE_KEY);
    if (current) queryClient.setQueryData(READ_STATE_KEY, update(current));
    send()
      .then((server) => queryClient.setQueryData(READ_STATE_KEY, server))
      .catch(() => queryClient.invalidateQueries({ queryKey: READ_STATE_KEY }));
  }, [queryClient]);

  const markRead = useCallback((id: string) => {
    apply(
      (r) => (r.ids.includes(id) ? r : { ...r, ids: [id, ...r.ids].slice(0, MAX_READ_IDS) }),
      () => post("read", { ids: [id] }),
    );
  }, [apply]);

  const markAllRead = useCallback((before: number) => {
    apply((r) => ({ before: Math.max(r.before, before), ids: r.ids }), () => post("read-all", { before }));
  }, [apply]);

  // One-time move of this browser's old local read state to the server.
  useEffect(() => {
    let legacy: unknown;
    try {
      const raw = localStorage.getItem(LEGACY_READ_KEY);
      if (raw === null) return;
      legacy = JSON.parse(raw);
    } catch {
      return;
    }
    const done = () => {
      try { localStorage.removeItem(LEGACY_READ_KEY); } catch { /* ignore */ }
      queryClient.invalidateQueries({ queryKey: READ_STATE_KEY });
    };
    if (!isReadState(legacy)) return done();
    post("read-all", { before: legacy.before })
      .then(() => (legacy as ReadState).ids.length ? post("read", { ids: (legacy as ReadState).ids.slice(0, MAX_READ_IDS) }) : null)
      .then(done, () => {});
  }, [queryClient]);

  return { read: data ?? ALL_READ, markRead, markAllRead };
}
