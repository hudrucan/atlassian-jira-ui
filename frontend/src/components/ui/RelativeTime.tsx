import { relativeTime } from "../../lib/format";

/** "2 hours ago", with the exact date and time on hover (and for screen readers via `dateTime`). */
export function RelativeTime({ iso, prefix = "", className }: { iso: string | null | undefined; prefix?: string; className?: string }) {
  const ms = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) return null;
  const exact = new Date(ms).toLocaleString();
  return (
    <time dateTime={iso!} title={`${prefix}${exact}`} className={className}>
      {relativeTime(ms)}
    </time>
  );
}
