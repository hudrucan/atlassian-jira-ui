import { Icon } from "../ui/Icon";
import { useQueryClient } from "@tanstack/react-query";
import Link from "@tiptap/extension-link";
import Mention from "@tiptap/extension-mention";
import Placeholder from "@tiptap/extension-placeholder";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useRef, useState } from "react";
import { adfToTiptap, tiptapToAdf } from "./adf";
import { mentionSuggestion } from "./mentions";
import { AdfBlockNode, AdfInlineNode } from "./nodes";
import { uploadName, uploadedToEditorNode } from "./uploads";
import type { UploadedAttachment } from "./uploads";
import { API } from "../../lib/api";
import { useJiraHost } from "../../lib/jira";
import type { AdfNode } from "../../types";

/* ── Rich Text Editor ── */

export const TOOLBAR_BTN =
  "rounded px-1.5 py-1 text-xs transition-colors cursor-pointer";

export const TOOLBAR_BTN_ACTIVE = "bg-zinc-700 text-zinc-100";

export const TOOLBAR_BTN_INACTIVE = "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200";

export function RichTextEditor({
  initialAdf,
  onSave,
  onCancel,
  placeholder = "Write a description...",
  saveLabel = "Save",
  saving = false,
  autoFocus = false,
  issueKey,
}: {
  initialAdf: AdfNode | null;
  onSave: (adf: AdfNode) => void;
  onCancel: () => void;
  placeholder?: string;
  saveLabel?: string;
  saving?: boolean;
  autoFocus?: boolean;
  /** Issue being edited: its viewers are offered for "@" mentions, and pasted/dropped files attach to it. */
  issueKey?: string;
}) {
  const queryClient = useQueryClient();
  const jiraHost = useJiraHost();
  const [uploading, setUploading] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // ProseMirror's paste/drop handlers are bound once; route them to the latest upload function.
  const uploadRef = useRef<(files: File[], pos?: number) => void>(() => {});

  const editor = useEditor({
    autofocus: autoFocus ? "end" : false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: false, // configured below
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: { class: "text-blue-400 underline" },
      }),
      Placeholder.configure({ placeholder }),
      Mention.configure({
        HTMLAttributes: { class: "rounded bg-blue-500/15 px-1 text-blue-700 dark:text-blue-300" },
        suggestion: mentionSuggestion(issueKey),
      }),
      AdfInlineNode,
      AdfBlockNode,
    ],
    content: initialAdf ? adfToTiptap(initialAdf) : undefined,
    editorProps: {
      attributes: {
        class:
          "prose dark:prose-invert prose-sm max-w-none min-h-[120px] px-3 py-2 focus:outline-none text-zinc-200",
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (!issueKey || !files.length) return false;
        event.preventDefault();
        uploadRef.current(files);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = Array.from((event as DragEvent).dataTransfer?.files ?? []);
        if (moved || !issueKey || !files.length) return false;
        event.preventDefault();
        setDragOver(false);
        uploadRef.current(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    },
  });

  uploadRef.current = async (files: File[], pos?: number) => {
    if (!editor || !issueKey || !files.length) return;
    setUploadError(null);
    setUploading((n) => n + files.length);
    try {
      const form = new FormData();
      files.forEach((f, i) => form.append("files", f, uploadName(f, i)));
      const res = await fetch(`${API}/api/issues/${issueKey}/attachments`, { method: "POST", body: form });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(typeof data?.detail === "string" ? data.detail : `Upload failed (${res.status})`);
      }
      const uploaded = (await res.json()) as UploadedAttachment[];
      // Refresh the issue so the attachment list (and embedded-media lookup) includes the new files.
      queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
      const nodes = uploaded.map((a) => uploadedToEditorNode(a, jiraHost));
      editor.chain().focus().insertContentAt(pos ?? editor.state.selection.to, nodes).run();
    } catch (e) {
      setUploadError((e as Error).message || "Upload failed");
    } finally {
      setUploading((n) => n - files.length);
    }
  };

  const handleSave = () => {
    if (!editor) return;
    const json = editor.getJSON();
    const adf = tiptapToAdf(json);
    onSave(adf);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (e.defaultPrevented) return; // consumed inside the editor (e.g. closing the @mention popup)
      onCancel();
    }
  };

  const addLink = () => {
    if (!editor) return;
    const url = window.prompt("Enter URL:");
    if (url) {
      editor.chain().focus().setLink({ href: url }).run();
    }
  };

  if (!editor) return null;

  return (
    <div onKeyDown={handleKeyDown} role="textbox" aria-label="Rich text editor">
      {/* Toolbar */}
      <div
        className="flex flex-wrap gap-0.5 border border-zinc-700 border-b-0 rounded-t bg-zinc-900 px-1.5 py-1"
        role="toolbar"
        aria-label="Formatting toolbar"
      >
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("bold") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE} font-bold`}
          aria-label="Bold"
          title="Bold"
        >
          B
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("italic") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE} italic`}
          aria-label="Italic"
          title="Italic"
        >
          I
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("strike") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE} line-through`}
          aria-label="Strikethrough"
          title="Strikethrough"
        >
          S
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleCode().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("code") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE} font-mono`}
          aria-label="Code"
          title="Code"
        >
          {"<>"}
        </button>
        <span className="w-px bg-zinc-700 mx-1" />
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("heading", { level: 1 }) ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Heading 1"
          title="Heading 1"
        >
          H1
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("heading", { level: 2 }) ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Heading 2"
          title="Heading 2"
        >
          H2
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("heading", { level: 3 }) ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Heading 3"
          title="Heading 3"
        >
          H3
        </button>
        <span className="w-px bg-zinc-700 mx-1" />
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("bulletList") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Bullet list"
          title="Bullet list"
        >
          •
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("orderedList") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Ordered list"
          title="Ordered list"
        >
          1.
        </button>
        <button
          type="button"
          onClick={addLink}
          className={`${TOOLBAR_BTN} ${editor.isActive("link") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE}`}
          aria-label="Link"
          title="Link"
        >
          <Icon name="link" className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          className={`${TOOLBAR_BTN} ${editor.isActive("codeBlock") ? TOOLBAR_BTN_ACTIVE : TOOLBAR_BTN_INACTIVE} font-mono`}
          aria-label="Code block"
          title="Code block"
        >
          {"{ }"}
        </button>
        {issueKey && (
          <>
            <span className="w-px bg-zinc-700 mx-1" />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`${TOOLBAR_BTN} ${TOOLBAR_BTN_INACTIVE}`}
              aria-label="Attach files"
              title="Attach files (or paste / drop them)"
            >
              <Icon name="paperclip" className="h-4 w-4" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              data-testid="attach-input"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                uploadRef.current(files);
              }}
            />
          </>
        )}
      </div>

      {/* Editor */}
      <div
        className={`rounded-b border bg-zinc-900 overflow-y-auto max-h-[400px] transition-colors ${dragOver ? "border-blue-500 ring-2 ring-blue-500/30" : "border-zinc-700"}`}
        onDragOver={(e) => { if (issueKey && e.dataTransfer.types.includes("Files")) setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={() => setDragOver(false)}
      >
        <EditorContent editor={editor} />
      </div>

      {(uploading > 0 || uploadError) && (
        <p className={`mt-1 text-xs ${uploadError ? "text-red-400" : "text-zinc-400"}`} role={uploadError ? "alert" : "status"}>
          {uploadError ?? `Uploading ${uploading} file${uploading === 1 ? "" : "s"}…`}
        </p>
      )}

      {/* Actions */}
      <div className="flex items-center gap-2 mt-2">
        <button
          onClick={handleSave}
          disabled={saving || uploading > 0}
          className="rounded bg-blue-600 px-3 py-1 text-xs text-white hover:bg-blue-500 transition-colors cursor-pointer disabled:opacity-50"
        >
          {saving ? "Saving…" : saveLabel}
        </button>
        <button
          onClick={onCancel}
          className="rounded bg-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:bg-zinc-600 transition-colors cursor-pointer"
        >
          Cancel
        </button>
        {issueKey && <span className="ml-auto hidden text-[11px] text-zinc-600 sm:inline">Paste or drop images/files to attach</span>}
      </div>
    </div>
  );
}
