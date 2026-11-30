import { useEffect, useRef } from "react";
import { Icon } from "../../components/ui/Icon";
import { attachmentUrl } from "../../lib/api";
import { formatBytes } from "../../lib/format";
import type { Attachment } from "../../types";

/* ── In-app attachment viewer ──
 * Opening an attachment used to navigate away (a new tab in the browser, but the app window
 * itself in an installed PWA), so Back left the app. The viewer stays in the page instead and
 * owns one history entry: Back closes it, as do ✕ / Escape / the backdrop.
 */

/** Types the backend serves inline (routers/attachments.py INLINE_SAFE_TYPES). */
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp"]);
const FRAME_TYPES = new Set(["application/pdf", "text/plain"]);

export function AttachmentViewer({
  attachments,
  index,
  onIndexChange,
  onClose,
}: {
  attachments: Attachment[];
  index: number;
  onIndexChange: (i: number) => void;
  onClose: () => void;
}) {
  const att = attachments[index];
  const pushed = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // One history entry (same URL) for the open viewer, so the Back button closes it.
  useEffect(() => {
    window.history.pushState({ ...(window.history.state ?? {}), attachmentViewer: true }, "", window.location.href);
    pushed.current = true;
    const onPop = () => {
      pushed.current = false;
      onCloseRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // Closed from the UI: drop our entry so Back afterwards goes where the user expects.
      if (pushed.current && window.history.state?.attachmentViewer) window.history.back();
    };
  }, []);

  const count = attachments.length;
  const go = (delta: number) => onIndexChange((index + delta + count) % count);

  // Keys win over the issue panel's own Escape handler (capture + stop).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        e.preventDefault();
        onCloseRef.current();
      } else if (count > 1 && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.stopImmediatePropagation();
        e.preventDefault();
        onIndexChange((index + (e.key === "ArrowLeft" ? -1 : 1) + count) % count);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [index, count, onIndexChange]);

  if (!att) return null;
  const url = attachmentUrl(att.id);
  const isImage = IMAGE_TYPES.has(att.mimeType);
  const inFrame = FRAME_TYPES.has(att.mimeType);
  const navBtn = "absolute top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/60 p-2 text-white hover:bg-black/80 cursor-pointer";

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-black/95 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Attachment ${att.filename}`}
      data-testid="attachment-viewer"
    >
      <div className="flex items-center gap-3 px-4 py-3 text-sm text-zinc-200">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-white" title={att.filename}>{att.filename}</p>
          <p className="text-xs text-zinc-400">
            {formatBytes(att.size)}
            {count > 1 && ` · ${index + 1} of ${count}`}
          </p>
        </div>
        <a
          href={attachmentUrl(att.id, true)}
          download
          className="flex items-center gap-1.5 rounded-md border border-white/20 px-2.5 py-1.5 text-xs text-white hover:bg-white/10"
        >
          <Icon name="download" className="h-4 w-4" /> Download
        </a>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="hidden rounded-md border border-white/20 px-2.5 py-1.5 text-xs text-white hover:bg-white/10 sm:block"
        >
          Open in new tab
        </a>
        <button onClick={onClose} className="rounded-md p-1.5 text-white hover:bg-white/10 cursor-pointer" aria-label="Close viewer">
          <Icon name="x" className="h-5 w-5" />
        </button>
      </div>

      {/* Backdrop: clicking empty space closes; the content stops propagation. */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-4" onClick={onClose}>
        {count > 1 && (
          <button onClick={(e) => { e.stopPropagation(); go(-1); }} className={`${navBtn} left-3`} aria-label="Previous attachment">
            <Icon name="chevron-left" className="h-5 w-5" />
          </button>
        )}
        <div className="flex h-full w-full items-center justify-center" onClick={(e) => e.stopPropagation()}>
          {isImage ? (
            <img key={att.id} src={url} alt={att.filename} className="max-h-full max-w-full object-contain" />
          ) : inFrame ? (
            <iframe key={att.id} src={url} title={att.filename} className="h-full w-full rounded bg-white" />
          ) : (
            <div className="rounded-lg border border-white/15 bg-zinc-900 px-6 py-8 text-center" data-testid="attachment-no-preview">
              <Icon name="file" className="mx-auto mb-3 h-10 w-10 text-zinc-500" />
              <p className="mb-1 text-sm text-zinc-200">No preview for this file type</p>
              <p className="mb-4 text-xs text-zinc-500">{att.mimeType || "unknown type"}</p>
              <a
                href={attachmentUrl(att.id, true)}
                download
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
              >
                <Icon name="download" className="h-4 w-4" /> Download
              </a>
            </div>
          )}
        </div>
        {count > 1 && (
          <button onClick={(e) => { e.stopPropagation(); go(1); }} className={`${navBtn} right-3`} aria-label="Next attachment">
            <Icon name="chevron-right" className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  );
}
