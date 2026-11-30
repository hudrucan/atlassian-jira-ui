import { attachmentUrl } from "../../lib/api";
import type { Attachment } from "../../types";

/* ── Attachment uploads (paste / drop / 📎 in the editor) ── */

export interface UploadedAttachment extends Attachment {
  /** Media Services id — lets the file be embedded so it also renders inline in Jira. */
  mediaId: string | null;
}

/**
 * Clipboard screenshots all arrive named "image.png". Give them Jira-style unique names
 * (image-YYYYMMDD-HHMMSS.png), since embedded media is matched to attachments by filename.
 */
export function uploadName(file: File, index: number): string {
  if (file.name && !/^image\.(png|jpe?g|gif|webp)$/i.test(file.name)) return file.name;
  const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `image-${stamp}${index ? `-${index}` : ""}.${ext}`;
}

/** Editor content for a freshly uploaded file: an embedded image/file card, or a link as a fallback. */
export function uploadedToEditorNode(a: UploadedAttachment, jiraHost: string): Record<string, unknown> {
  if (a.mediaId) {
    const media = { type: "media", attrs: { type: "file", id: a.mediaId, collection: "", alt: a.filename } };
    const isImage = a.mimeType.startsWith("image/") && !a.mimeType.includes("svg");
    const adf = isImage
      ? { type: "mediaSingle", attrs: { layout: "center" }, content: [media] }
      : { type: "mediaGroup", content: [media] };
    return { type: "adfBlock", attrs: { adf } };
  }
  const href = jiraHost ? `${jiraHost}/rest/api/3/attachment/content/${a.id}` : attachmentUrl(a.id);
  return { type: "paragraph", content: [{ type: "text", text: `📎 ${a.filename}`, marks: [{ type: "link", attrs: { href } }] }] };
}
