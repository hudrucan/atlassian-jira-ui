import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

/**
 * Clamps tall content to `maxHeight` with a fade and a "Show more" toggle. Content only a little
 * taller than the clamp (< `slack`) is shown in full — expanding for a couple of lines isn't worth
 * a click. Re-measures as the content grows (images loading, edits).
 */
export function Collapsible({
  children,
  maxHeight = 320,
  slack = 120,
  fadeClass = "from-zinc-900",
  testId,
  open = false,
}: {
  children: React.ReactNode;
  maxHeight?: number;
  slack?: number;
  /** Gradient start colour: the background the content sits on. "mask" fades the content itself
   * instead, for content on a background a gradient can't match (e.g. unframed replies). */
  fadeClass?: string;
  /** Start expanded (e.g. the comment a notification points to). */
  open?: boolean;
  testId?: string;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  const [expanded, setExpanded] = useState(open);
  useLayoutEffect(() => { if (open) setExpanded(true); }, [open]);
  const mask = fadeClass === "mask";

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () => setTall(el.scrollHeight > maxHeight + slack);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [maxHeight, slack]);

  const clamped = tall && !expanded;

  const collapse = () => {
    setExpanded(false);
    // Coming back from a long read: keep the start of the content on screen.
    const top = rootRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) rootRef.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  };

  return (
    <div ref={rootRef} className="scroll-mt-4" data-testid={testId} data-clamped={clamped || undefined}>
      <div className="relative">
        <div
          ref={contentRef}
          data-collapsible
          className="overflow-hidden"
          style={clamped ? { maxHeight, ...(mask && { maskImage: "linear-gradient(to bottom, black 65%, transparent)", WebkitMaskImage: "linear-gradient(to bottom, black 65%, transparent)" }) } : undefined}
        >
          {children}
        </div>
        {clamped && !mask && <div className={`pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t ${fadeClass} to-transparent`} />}
      </div>
      {tall && (
        <button
          onClick={expanded ? collapse : () => setExpanded(true)}
          className="mt-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-400 hover:bg-zinc-800 hover:text-blue-300 cursor-pointer"
          aria-expanded={expanded}
        >
          <Icon name={expanded ? "chevron-up" : "chevron-down"} className="h-3.5 w-3.5" />
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}
