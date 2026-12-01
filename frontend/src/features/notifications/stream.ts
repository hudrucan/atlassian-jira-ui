import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { API } from "../../lib/api";
import { READ_STATE_KEY } from "./readState";
import type { ReadState } from "./readState";

/* ── Live notifications (SSE) ──
 * The backend watches Jira in the background and pushes `notifications` (new activity) and
 * `read` (read state changed on any device). While connected the bell doesn't poll; if the
 * stream drops, EventSource reconnects by itself and the bell polls meanwhile.
 */

export function useNotificationStream(): boolean {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const source = new EventSource(`${API}/api/notifications/stream`);
    let reconnect = false;
    source.addEventListener("ready", () => {
      setConnected(true);
      // After a drop, catch up on anything missed (the first connect just loaded it).
      if (reconnect) queryClient.invalidateQueries({ queryKey: ["notifications"] });
      reconnect = true;
    });
    source.addEventListener("notifications", () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    });
    source.addEventListener("read", (e) => {
      try {
        queryClient.setQueryData<ReadState>(READ_STATE_KEY, JSON.parse((e as MessageEvent).data));
      } catch {
        queryClient.invalidateQueries({ queryKey: READ_STATE_KEY });
      }
    });
    source.onerror = () => setConnected(false);
    return () => source.close();
  }, [queryClient]);

  return connected;
}
