import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

// ─── Manual refresh ─────────────────────────────────────────────────
// Lists come from the persisted cache and only refetch when stale; these force everything on
// screen to refetch now (header ↻ button, or pulling down on touch screens).

export function useRefreshAll() {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const inFlight = useRef<Promise<void> | null>(null);
  const refresh = useCallback(() => {
    if (!inFlight.current) {
      setRefreshing(true);
      inFlight.current = queryClient
        .refetchQueries({ type: "active" })
        .catch(() => {})
        .finally(() => {
          inFlight.current = null;
          setRefreshing(false);
        });
    }
    return inFlight.current;
  }, [queryClient]);
  return { refresh, refreshing };
}

export const PULL_THRESHOLD = 64;
const RESISTANCE = 0.5;

/** Pull-down distance (px, damped) while the user drags down from the top of `el`'s scroll area. */
export function usePullToRefresh(el: HTMLElement | null, onRefresh: () => unknown) {
  const [pull, setPull] = useState(0);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    if (!el) return;
    let start: { x: number; y: number } | null = null;
    let distance = 0;

    // Every scrollable box between the touch and the container must be scrolled to its top.
    const atTop = (target: EventTarget | null) => {
      for (let n = target as HTMLElement | null; n; n = n.parentElement) {
        if (n.scrollTop > 0) return false;
        if (n === el) return true;
      }
      return true;
    };
    const cancel = () => {
      start = null;
      distance = 0;
      setPull(0);
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !atTop(e.target)) return cancel();
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      distance = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      // A drag-and-drop or another gesture owns this touch.
      if (e.defaultPrevented || e.touches.length !== 1) return cancel();
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (distance === 0 && Math.abs(dx) > Math.abs(dy)) return cancel(); // horizontal swipe
      distance = Math.max(0, dy * RESISTANCE);
      setPull(Math.min(distance, PULL_THRESHOLD * 1.5));
    };
    const onEnd = () => {
      if (!start) return;
      const pulled = distance >= PULL_THRESHOLD;
      cancel();
      if (pulled) onRefreshRef.current();
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: true });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", cancel);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", cancel);
    };
  }, [el]);

  return pull;
}
