import { Icon } from "../ui/Icon";
import { createContext, useContext } from "react";
import { fileUrl } from "../../lib/api";
import { useJiraHost } from "../../lib/jira";
import { LinkRouterContext, cardLabel, internalLinkClick, internalTarget } from "../../lib/links";
import { safeHref } from "../../lib/format";
import type { AdfNode, Attachment } from "../../types";

/** The signed-in account: mentions of it stand out, like Jira's own. */
export const MyAccountContext = createContext<string | null>(null);

function Mention({ id, text }: { id?: string; text?: string }) {
  const me = useContext(MyAccountContext);
  const self = !!me && id === me;
  return (
    <span
      className={self ? "rounded bg-blue-600 px-1 text-white" : "rounded bg-blue-500/15 px-1 text-blue-700 dark:text-blue-300"}
      data-testid="adf-mention"
      data-self={self || undefined}
    >
      {text || "@unknown"}
    </span>
  );
}

/** Confluence inline comments on the page being read: which annotation ids have an open comment,
 * which one is flashing, and what clicking one does. Absent (null) everywhere else. */
export const InlineCommentsContext = createContext<{ open: Set<string>; active: string | null; onOpen: (ref: string) => void } | null>(null);

function InlineAnchor({ id, children }: { id: string; children: React.ReactNode }) {
  const ctx = useContext(InlineCommentsContext);
  if (!ctx || !ctx.open.has(id)) return <>{children}</>;
  return (
    <mark
      data-annotation={id}
      role="button"
      tabIndex={0}
      title="Inline comment: show it"
      onClick={() => ctx.onOpen(id)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ctx.onOpen(id); } }}
      className={`scroll-mt-24 cursor-pointer rounded-sm text-inherit underline decoration-amber-400/70 decoration-2 underline-offset-4 transition-colors ${ctx.active === id ? "bg-amber-400/40" : "bg-amber-400/15 hover:bg-amber-400/25"}`}
    >
      {children}
    </mark>
  );
}

/** Attachments of the issue being viewed — lets ADF `media` nodes resolve to real files. */
export const AttachmentsContext = createContext<Attachment[]>([]);

/** Opens the in-app attachment viewer (null outside an issue panel → plain links). */
export const AttachmentViewerContext = createContext<((attachmentId: string) => void) | null>(null);

/** Plain click opens the viewer; modified clicks (⌘/Ctrl/Shift/middle) keep the link's new-tab behaviour. */
export function viewerClick(open: ((id: string) => void) | null, id: string) {
  return (e: React.MouseEvent) => {
    if (!open || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    open(id);
  };
}

/* ── ADF Renderer ── */

export function AdfRenderer({ node }: { node: AdfNode }) {
  if (!node) return null;

  if (node.type === "text") {
    let element: React.ReactNode = node.text || "";
    if (node.marks) {
      for (const mark of node.marks) {
        if (mark.type === "strong") element = <strong>{element}</strong>;
        else if (mark.type === "em") element = <em>{element}</em>;
        else if (mark.type === "code") element = <code className="rounded border border-amber-200 bg-amber-100 px-1 py-px font-mono text-[0.9em] text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/12 dark:text-amber-300">{element}</code>;
        else if (mark.type === "link" && safeHref(mark.attrs?.href)) {
          element = <AdfLink href={safeHref(mark.attrs?.href)!}>{element}</AdfLink>;
        }
        else if (mark.type === "annotation" && mark.attrs?.annotationType === "inlineComment" && typeof mark.attrs?.id === "string") {
          element = <InlineAnchor id={mark.attrs.id}>{element}</InlineAnchor>;
        }
        else if (mark.type === "strike") element = <s>{element}</s>;
        else if (mark.type === "underline") element = <u>{element}</u>;
        else if (mark.type === "subsup") element = mark.attrs?.type === "sub" ? <sub>{element}</sub> : <sup>{element}</sup>;
        else if (mark.type === "textColor" && typeof mark.attrs?.color === "string" && /^#[0-9a-f]{3,8}$/i.test(mark.attrs.color)) {
          element = <span style={{ color: mark.attrs.color }}>{element}</span>;
        }
      }
    }
    return <>{element}</>;
  }

  const children = (node.content || []).map((child, i) => <AdfRenderer key={i} node={child} />);
  const attrs = node.attrs || {};

  switch (node.type) {
    case "mention":
      return <Mention id={attrs.id as string | undefined} text={attrs.text as string | undefined} />;
    case "emoji":
      return <span>{(attrs.text as string) || (attrs.shortName as string) || ""}</span>;
    case "inlineCard":
    case "blockCard":
    case "embedCard": {
      const href = safeHref(attrs.url);
      if (!href) return null;
      const link = <AdfCard href={href} />;
      return node.type === "inlineCard" ? link : <div>{link}</div>;
    }
    case "status":
      return <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-zinc-300">{attrs.text as string}</span>;
    case "date": {
      const ts = Number(attrs.timestamp);
      return <span className="rounded bg-zinc-800 px-1 text-zinc-300">{Number.isFinite(ts) ? new Date(ts).toLocaleDateString() : ""}</span>;
    }
    case "rule":
      return <hr className="border-zinc-800" />;
    case "panel": {
      const tone: Record<string, string> = {
        info: "border-blue-500 bg-blue-500/10",
        note: "border-purple-500 bg-purple-500/10",
        success: "border-green-500 bg-green-500/10",
        warning: "border-yellow-500 bg-yellow-500/10",
        error: "border-red-500 bg-red-500/10",
      };
      return <div className={`rounded-md border-l-4 px-3 py-2 space-y-2 ${tone[attrs.panelType as string] || "border-zinc-600 bg-zinc-800/40"}`}>{children}</div>;
    }
    case "table":
      return (
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-sm"><tbody>{children}</tbody></table>
        </div>
      );
    // Cells are at least one line tall (height acts as a minimum on table cells), so empty rows
    // read as blank rows instead of collapsing into thin stripes.
    case "tableRow":
      return <tr>{children}</tr>;
    case "tableHeader": {
      const { className, ...cell } = cellProps(attrs);
      return <th {...cell} className={`h-8 border border-zinc-700 bg-zinc-900 px-2 py-1 text-left align-top font-semibold text-zinc-200 ${className ?? ""}`}>{children}</th>;
    }
    case "tableCell": {
      const { className, ...cell } = cellProps(attrs);
      return <td {...cell} className={`h-8 border border-zinc-800 px-2 py-1 align-top ${className ?? ""}`}>{children}</td>;
    }
    case "taskList":
    case "decisionList":
      return <ul className="space-y-1 text-zinc-300">{children}</ul>;
    case "taskItem":
      return (
        <li className="flex gap-2">
          <input type="checkbox" checked={attrs.state === "DONE"} readOnly disabled className="mt-1" aria-label="Task" />
          <div>{children}</div>
        </li>
      );
    case "decisionItem":
      return <li className="flex gap-2"><span className="text-green-400">✔</span><div>{children}</div></li>;
    case "expand":
    case "nestedExpand":
      return (
        <details className="rounded border border-zinc-800 px-3 py-2">
          <summary className="cursor-pointer text-zinc-300">{(attrs.title as string) || "Details"}</summary>
          <div className="mt-2 space-y-2">{children}</div>
        </details>
      );
    case "extension":
    case "inlineExtension":
      // Confluence macros (TOC, Jira issues, charts…) render server-side only.
      return <MacroPlaceholder name={(attrs.extensionKey as string) || "macro"} inline={node.type === "inlineExtension"} />;
    case "bodiedExtension":
      return <div className="space-y-2">{children}</div>;
    case "layoutSection":
      return <div className="grid gap-4 md:grid-flow-col md:auto-cols-fr">{children}</div>;
    case "layoutColumn":
      return <div className="min-w-0 space-y-3">{children}</div>;
    case "mediaSingle":
      return <div className="my-2">{children}</div>;
    case "mediaGroup":
      return <div className="flex flex-wrap gap-2">{children}</div>;
    case "media":
    case "mediaInline":
      return <AdfMedia node={node} />;
    case "doc":
      return <div className="adf-content space-y-3">{children}</div>;
    case "paragraph":
      return <p className="text-zinc-300 leading-relaxed">{children}</p>;
    case "heading": {
      const level = (node.attrs?.level as number) || 1;
      const cls = level === 1 ? "text-xl font-bold text-zinc-100" : level === 2 ? "text-lg font-semibold text-zinc-100" : "text-base font-semibold text-zinc-200";
      return <div className={cls} role="heading" aria-level={level}>{children}</div>;
    }
    case "bulletList":
      return <ul className="list-disc pl-5 space-y-1 text-zinc-300">{children}</ul>;
    case "orderedList":
      return <ol className="list-decimal pl-5 space-y-1 text-zinc-300">{children}</ol>;
    case "listItem":
      return <li>{children}</li>;
    case "codeBlock":
      return (
        <pre className="rounded-lg bg-zinc-900 border border-zinc-800 p-3 text-sm font-mono text-zinc-300 overflow-x-auto">
          <code>{children}</code>
        </pre>
      );
    case "blockquote":
      return <blockquote className="border-l-4 border-zinc-700 pl-4 text-zinc-400 italic">{children}</blockquote>;
    case "hardBreak":
      return <br />;
    default:
      return <>{children}</>;
  }
}

const span = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 1 && v <= 100 ? v : undefined);

/** True for white/grey fills (low saturation): they only make sense on a light page. */
export function isNeutralColor(hex: string): boolean {
  let h = hex.replace("#", "");
  if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split("").map((c) => c + c).join("");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
  return sat < 0.2;
}

/**
 * Table cell attrs: merged cells, Confluence column widths and background colours. Colours are
 * themed in CSS (.adf-cell-bg): the real colour on light, a light tint on dark, and neutral
 * (white/grey) fills dropped on dark — mixing those into a dark page gives unreadable grey.
 */
function cellProps(attrs: Record<string, unknown>): { colSpan?: number; rowSpan?: number; style?: React.CSSProperties; className?: string } {
  const style: Record<string, string | number> = {};
  const widths = Array.isArray(attrs.colwidth) ? attrs.colwidth.filter((w): w is number => typeof w === "number" && w > 0) : [];
  if (widths.length) style.minWidth = Math.min(800, widths.reduce((a, b) => a + b, 0));
  const bg = typeof attrs.background === "string" && /^#[0-9a-f]{3,8}$/i.test(attrs.background) ? attrs.background : null;
  let className: string | undefined;
  if (bg) {
    style["--cell-bg"] = bg;
    className = isNeutralColor(bg) ? "adf-cell-bg adf-cell-neutral" : "adf-cell-bg";
  }
  return {
    colSpan: span(attrs.colspan),
    rowSpan: span(attrs.rowspan),
    style: Object.keys(style).length ? (style as React.CSSProperties) : undefined,
    className,
  };
}

/** A text link; links to this site's issues / Confluence pages open in-app. */
function AdfLink({ href, children }: { href: string; children: React.ReactNode }) {
  const open = useContext(LinkRouterContext);
  const host = useJiraHost();
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" onClick={internalLinkClick(open, href, host)} className="text-blue-400 underline hover:text-blue-300">
      {children}
    </a>
  );
}

/** Smart-link card: shows the issue key / page title instead of the raw URL. */
function AdfCard({ href }: { href: string }) {
  const open = useContext(LinkRouterContext);
  const host = useJiraHost();
  const target = internalTarget(href, host);
  const label = cardLabel(href, host);
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={internalLinkClick(open, href, host)}
      title={href}
      className={target ? "inline-flex max-w-full items-center gap-1 rounded border border-zinc-700 bg-zinc-800/60 px-1.5 align-baseline text-blue-400 no-underline hover:border-zinc-600 hover:text-blue-300" : "break-all text-blue-400 underline hover:text-blue-300"}
      data-testid="adf-card"
    >
      {target && <Icon name={target.kind === "issue" ? "check-circle" : "file-text"} className="h-3.5 w-3.5 shrink-0" />}
      <span className={target ? "truncate" : undefined}>{label}</span>
    </a>
  );
}

function MacroPlaceholder({ name, inline }: { name: string; inline: boolean }) {
  const Tag = inline ? "span" : "div";
  return (
    <Tag className="inline-flex items-center gap-1.5 rounded border border-dashed border-zinc-700 px-2 py-1 text-xs text-zinc-500" data-testid="adf-macro">
      <Icon name="info" className="h-3.5 w-3.5" /> {name} macro — view in Confluence
    </Tag>
  );
}

/** ADF media node → its attachment: by media id (Confluence) or by filename in `alt` (Jira). */
export function AdfMedia({ node }: { node: AdfNode }) {
  const attachments = useContext(AttachmentsContext);
  const openViewer = useContext(AttachmentViewerContext);
  const alt = (node.attrs?.alt as string) || "";
  const mediaId = (node.attrs?.id as string) || "";
  const att = (mediaId && attachments.find((a) => a.mediaId === mediaId)) || (alt ? attachments.find((a) => a.filename === alt) : undefined);

  if (!att) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-400"
        title="Embedded file is not among this issue's attachments — open the issue in Jira to view it"
        data-testid="adf-media-missing"
      >
        <Icon name="paperclip" className="h-3.5 w-3.5" /> {alt || "Embedded file"}
      </span>
    );
  }

  const isImage = att.mimeType.startsWith("image/") && !att.mimeType.includes("svg");
  return (
    <a href={fileUrl(att)} target="_blank" rel="noopener noreferrer" onClick={viewerClick(openViewer, att.id)} className="inline-block max-w-full" title={att.filename}>
      {isImage ? (
        <img src={fileUrl(att)} alt={att.filename} loading="lazy" className="max-h-96 max-w-full rounded border border-zinc-800" />
      ) : (
        <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-blue-400 hover:text-blue-300"><Icon name="paperclip" className="h-3.5 w-3.5" /> {att.filename}</span>
      )}
    </a>
  );
}
