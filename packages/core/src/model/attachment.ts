// The opt-in file attachment block. Not part of coreBlocks: a host registers it (editor, server and
// view alike). Its React view is @jul-editor/react's AttachmentView.
import { newId } from "./id.js";
import { defineBlock } from "./schema.js";
import type { Block } from "./types.js";
import { sanitizeUrl } from "./url.js";

/** Opt in with Editor.Plugin blocks={[attachmentBlock]} renderers={{attachment: AttachmentView}}. */
export const attachmentBlock = defineBlock({
  type: "attachment", content: "none", children: "none",
  props: {src: "", name: "", mimeType: "", size: 0, assetId: null},
  toMarkdown(block) { return "```jul-editor-attachment\n" + encodeURIComponent(JSON.stringify({...block.props, src: sanitizeUrl(String(block.props.src ?? ""), "image") ?? ""})) + "\n```"; },
  fromMarkdown: {fence: "jul-editor-attachment", parse(token) { return parseAttachment(token.text); }},
  toHTML(block, ctx) {
    const src = ctx.sanitizeUrl(String(block.props.src ?? ""), "image") ?? "";
    return '<a data-jul-editor-attachment="' + ctx.escapeAttr(encodeURIComponent(JSON.stringify({...block.props, src}))) + '" href="' + ctx.escapeAttr(src) + '">' + ctx.escapeText(String(block.props.name ?? "")) + '</a>';
  },
  fromHTML: {selector: "[data-jul-editor-attachment]", parse(el) { return parseAttachment(el.getAttribute("data-jul-editor-attachment") ?? ""); }},
  toText(block) { return String(block.props.name ?? ""); },
});
function parseAttachment(encoded: string): Block | null {
  try {
    const raw: unknown = JSON.parse(decodeURIComponent(encoded.trim()));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const p = raw as Record<string, unknown>;
    return {id: newId(), type: "attachment", props: {
      src: typeof p.src === "string" ? sanitizeUrl(p.src, "image") ?? "" : "",
      name: typeof p.name === "string" ? p.name : "",
      mimeType: typeof p.mimeType === "string" ? p.mimeType : "",
      size: typeof p.size === "number" && Number.isFinite(p.size) && p.size >= 0 ? p.size : 0,
      assetId: typeof p.assetId === "string" ? p.assetId : null,
    }};
  } catch { return null; }
}
export function createAttachmentBlock(file: File): Block {
  return {id: newId(), type: "attachment", props: {src: "", name: file.name, mimeType: file.type, size: file.size}};
}
