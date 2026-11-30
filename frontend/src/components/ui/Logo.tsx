import { useId } from "react";

/** Taskara mark: a three-lane kanban (to do, in progress, done ✓). Same artwork as public/icon.svg. */
export function Logo({ className = "h-6 w-6" }: { className?: string }) {
  const gradient = useId();
  return (
    <svg className={className} viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3b82f6" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="112" fill={`url(#${gradient})`} />
      <g fill="#fff">
        <rect x="100" y="108" width="92" height="132" rx="22" />
        <rect x="100" y="260" width="92" height="144" rx="22" opacity=".55" />
        <rect x="210" y="108" width="92" height="196" rx="22" opacity=".8" />
        <rect x="320" y="108" width="92" height="92" rx="22" />
      </g>
      <path d="M342 154l16 16 32-32" fill="none" stroke="#5b3ee0" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
