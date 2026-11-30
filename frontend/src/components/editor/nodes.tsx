import { Node as TiptapNode, mergeAttributes, NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import type { NodeViewProps } from "@tiptap/react";
import { AdfRenderer } from "./AdfRenderer";
import type { AdfNode } from "../../types";

/** Renders a preserved (non-editable) ADF node inside the editor exactly as it shows in read mode. */
export function PreservedAdfView({ node }: NodeViewProps) {
  const adf = node.attrs.adf as AdfNode | null;
  const inline = node.type.name === "adfInline";
  return (
    <NodeViewWrapper
      as={inline ? "span" : "div"}
      contentEditable={false}
      className={inline ? "" : "my-2 rounded border border-dashed border-zinc-700 p-2"}
      title="Kept as-is (edit this part in Jira)"
      data-testid="preserved-adf"
    >
      {adf && <AdfRenderer node={adf} />}
    </NodeViewWrapper>
  );
}

export const AdfInlineNode = TiptapNode.create({
  name: "adfInline",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { adf: { default: null, rendered: false } };
  },
  parseHTML() {
    return [];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-adf-inline": "" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(PreservedAdfView, { as: "span" });
  },
});

export const AdfBlockNode = TiptapNode.create({
  name: "adfBlock",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return { adf: { default: null, rendered: false } };
  },
  parseHTML() {
    return [];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-adf-block": "" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(PreservedAdfView);
  },
});
