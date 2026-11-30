import type { AdfNode } from "../../types";

/* ── ADF ↔ TipTap Conversion ── */

// ADF nodes the TipTap editor edits natively. Every other node (images, tables, panels, emoji,
// smart links, …) travels through the editor untouched as an atomic "preserved" node, so editing a
// comment or description never drops content.
export const EDITOR_NATIVE_NODES = new Set(["doc", "paragraph", "text", "heading", "bulletList", "orderedList", "listItem", "codeBlock", "blockquote", "hardBreak", "rule", "mention"]);

export const ADF_INLINE_NODES = new Set(["mention", "emoji", "inlineCard", "status", "date", "mediaInline", "placeholder", "inlineExtension"]);

// Marks the editor can carry. Text inside native nodes using anything else (text colour,
// sub/superscript, …) would lose that formatting, so such content is still edited in Jira.
export const EDITOR_MARK_TYPES = new Set(["strong", "em", "strike", "code", "link", "underline"]);

export function adfIsEditable(node: AdfNode | null | undefined): boolean {
  if (!node) return true;
  if (!EDITOR_NATIVE_NODES.has(node.type)) return true; // preserved verbatim
  if (node.marks?.some((m) => !EDITOR_MARK_TYPES.has(m.type))) return false;
  return (node.content || []).every(adfIsEditable);
}

export function adfIsBlank(node: AdfNode): boolean {
  if (node.type === "text") return !(node.text || "").trim();
  if (node.type === "doc" || node.type === "paragraph" || node.type === "hardBreak") {
    return (node.content || []).every(adfIsBlank);
  }
  return false;
}

export const ADF_TO_TIPTAP_MARKS: Record<string, string> = {
  strong: "bold",
  em: "italic",
  strike: "strike",
  code: "code",
  link: "link",
  underline: "underline",
};

export const TIPTAP_TO_ADF_MARKS: Record<string, string> = {
  bold: "strong",
  italic: "em",
  strike: "strike",
  code: "code",
  link: "link",
  underline: "underline",
};

export function adfToTiptap(node: AdfNode): Record<string, unknown> {
  if (node.type === "text") {
    const result: Record<string, unknown> = { type: "text", text: node.text || "" };
    if (node.marks?.length) {
      result.marks = node.marks.map((m) => ({
        type: ADF_TO_TIPTAP_MARKS[m.type] || m.type,
        ...(m.attrs ? { attrs: m.attrs } : {}),
      }));
    }
    return result;
  }

  if (node.type === "rule") return { type: "horizontalRule" };
  if (node.type === "mention") {
    const text = (node.attrs?.text as string) || "";
    return { type: "mention", attrs: { id: node.attrs?.id ?? null, label: text.replace(/^@/, "") || null } };
  }
  if (!EDITOR_NATIVE_NODES.has(node.type)) {
    return { type: ADF_INLINE_NODES.has(node.type) ? "adfInline" : "adfBlock", attrs: { adf: node } };
  }
  if (node.type === "orderedList") {
    // ADF numbers lists with `order`; TipTap calls it `start`.
    return { type: "orderedList", attrs: { start: (node.attrs?.order as number) ?? 1 }, content: (node.content || []).map(adfToTiptap) };
  }

  const result: Record<string, unknown> = { type: node.type };

  if (node.attrs) {
    result.attrs = node.attrs;
  }

  if (node.content?.length) {
    result.content = node.content.map(adfToTiptap);
  }

  return result;
}

export function tiptapToAdf(node: Record<string, unknown>): AdfNode {
  if (node.type === "text") {
    const result: AdfNode = { type: "text", text: (node.text as string) || "" };
    if (node.marks && Array.isArray(node.marks) && node.marks.length) {
      result.marks = node.marks.map((m: { type: string; attrs?: Record<string, unknown> }) => {
        const adfType = TIPTAP_TO_ADF_MARKS[m.type] || m.type;
        if (adfType === "link" && m.attrs) {
          return { type: adfType, attrs: { href: m.attrs.href as string } };
        }
        return { type: adfType, ...(m.attrs ? { attrs: m.attrs } : {}) };
      });
    }
    return result;
  }

  if (node.type === "adfInline" || node.type === "adfBlock") {
    return (node.attrs as { adf: AdfNode }).adf;
  }
  if (node.type === "horizontalRule") return { type: "rule" };
  if (node.type === "mention") {
    const attrs = (node.attrs || {}) as { id?: string | null; label?: string | null };
    return { type: "mention", attrs: { id: attrs.id ?? "", text: `@${attrs.label ?? ""}` } };
  }
  if (node.type === "orderedList") {
    const start = Number((node.attrs as { start?: number } | undefined)?.start ?? 1);
    return {
      type: "orderedList",
      attrs: { order: Number.isFinite(start) ? start : 1 },
      content: ((node.content as Record<string, unknown>[] | undefined) || []).map(tiptapToAdf),
    };
  }

  const result: AdfNode = { type: node.type as string };

  if (node.type === "doc") {
    result.version = 1;
  }

  if (node.attrs) {
    const attrs = node.attrs as Record<string, unknown>;
    // Only include non-null attrs that ADF expects
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (v != null) cleaned[k] = v;
    }
    if (Object.keys(cleaned).length) {
      result.attrs = cleaned;
    }
  }

  if (node.content && Array.isArray(node.content) && node.content.length) {
    result.content = node.content.map(tiptapToAdf);
  }

  return result;
}
