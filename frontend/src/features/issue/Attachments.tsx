import { useContext } from "react";
import { AttachmentViewerContext, viewerClick } from "../../components/editor/AdfRenderer";
import { Icon } from "../../components/ui/Icon";
import type { IconName } from "../../components/ui/Icon";
import { attachmentUrl, thumbnailUrl } from "../../lib/api";
import { formatBytes } from "../../lib/format";
import type { Attachment } from "../../types";

/* ── Attachments ── */

export function attachmentIcon(mime: string): IconName {
  if (mime.startsWith("image/")) return "image";
  if (mime === "application/pdf") return "file-text";
  if (mime.startsWith("video/")) return "film";
  if (mime.startsWith("audio/")) return "music";
  if (/zip|compressed|tar|gzip/.test(mime)) return "archive";
  if (/sheet|excel|csv/.test(mime)) return "sheet";
  if (/text|json|xml/.test(mime)) return "file-text";
  return "file";
}

export function AttachmentList({ attachments }: { attachments: Attachment[] }) {
  const openViewer = useContext(AttachmentViewerContext);
  if (!attachments.length) return null;
  return (
    <div data-testid="attachments">
      <label className="block text-xs text-zinc-500 mb-2">Attachments ({attachments.length})</label>
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {attachments.map((a) => (
          <li key={a.id} className="overflow-hidden rounded-md border border-zinc-800 bg-zinc-900/50 hover:border-zinc-700 transition-colors" data-testid="attachment">
            <a href={attachmentUrl(a.id)} target="_blank" rel="noopener noreferrer" onClick={viewerClick(openViewer, a.id)} title={`Open ${a.filename}`} className="block">
              {a.hasThumbnail ? (
                <img src={thumbnailUrl(a.id)} alt="" loading="lazy" className="h-24 w-full object-cover bg-zinc-900" />
              ) : (
                <div className="flex h-24 items-center justify-center bg-zinc-900 text-zinc-500" aria-hidden="true"><Icon name={attachmentIcon(a.mimeType)} className="h-8 w-8" /></div>
              )}
            </a>
            <div className="flex items-center gap-1 px-2 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs text-zinc-200" title={a.filename}>{a.filename}</p>
                <p className="text-[11px] text-zinc-500">
                  {formatBytes(a.size)}
                  {a.created ? ` · ${new Date(a.created).toLocaleDateString()}` : ""}
                </p>
              </div>
              <a
                href={attachmentUrl(a.id, true)}
                download
                aria-label={`Download ${a.filename}`}
                title="Download"
                className="shrink-0 rounded px-1.5 py-0.5 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                ↓
              </a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
