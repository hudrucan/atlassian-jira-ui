/* ── Loading indicators: spinner, pull-to-refresh circle, top progress bar ── */

const R = 9;
const CIRCUMFERENCE = 2 * Math.PI * R;

/** Material-style indeterminate spinner: a rotating arc. */
export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={`${className} animate-spin text-blue-500`} viewBox="0 0 24 24" fill="none" role="img" aria-label="Loading">
      <circle cx="12" cy="12" r={R} stroke="currentColor" strokeOpacity=".2" strokeWidth="2.5" />
      <circle
        cx="12" cy="12" r={R}
        stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
        strokeDasharray={`${CIRCUMFERENCE * 0.28} ${CIRCUMFERENCE}`}
        transform="rotate(-90 12 12)"
      />
    </svg>
  );
}

/** The circle that follows a pull-to-refresh gesture, like Chrome's: the arc grows with the pull
 *  (and turns blue once far enough), then spins while refreshing. */
export function PullIndicator({ progress, refreshing }: { progress: number; refreshing: boolean }) {
  const p = Math.max(0, Math.min(1, progress));
  return (
    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-900 shadow-lg shadow-black/30 ring-1 ring-zinc-700/60">
      {refreshing ? (
        <Spinner className="h-6 w-6" />
      ) : (
        <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ transform: `rotate(${p * 270}deg)` }}>
          <circle
            cx="12" cy="12" r={R}
            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
            strokeDasharray={`${CIRCUMFERENCE * 0.8 * p} ${CIRCUMFERENCE}`}
            transform="rotate(-90 12 12)"
            className={p >= 1 ? "text-blue-500" : "text-zinc-400"}
          />
        </svg>
      )}
    </div>
  );
}

/** A thin indeterminate bar along the top edge of its (relative) container. */
export function TopProgress({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-40 h-0.5 overflow-hidden bg-blue-500/15" role="progressbar" aria-label="Refreshing" data-testid="top-progress">
      <div className="taskara-indeterminate h-full w-1/3 bg-blue-500" />
    </div>
  );
}
