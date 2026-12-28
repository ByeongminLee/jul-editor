// Mention inline hooks (toMarkdown/toHTML/toText/fromMarkdownLink) for the builtins.
import type { RenderCtx } from "../../model/schema.js";
import type { Inline } from "../../model/types.js";

export function parseMentionHref(href: string): { kind: string; id: string } | null {
  const m = /^jul-editor:([^/]+)\/(.*)$/.exec(href);
  if (!m) return null;
  try {
    return { kind: decodeURIComponent(m[1]!), id: decodeURIComponent(m[2]!) };
  } catch {
    return null;
  }
}

export const mentionToMarkdown = (inl: Inline, ctx: RenderCtx) => {
  const { kind, id, label } = (inl as { attrs: { kind: string; id: string; label: string } }).attrs;
  return `[${kind === "tag" ? "#" : "@"}${ctx.escapeText(label)}](jul-editor:${encodeURIComponent(kind)}/${encodeURIComponent(id)})`;
};

export const mentionToHtml = (inl: Inline, ctx: RenderCtx) => {
  const { kind, id, label } = (inl as { attrs: { kind: string; id: string; label: string } }).attrs;
  const href = `jul-editor:${encodeURIComponent(kind)}/${encodeURIComponent(id)}`;
  return `<a data-mention data-kind="${ctx.escapeAttr(kind)}" data-id="${ctx.escapeAttr(id)}" href="${ctx.escapeAttr(href)}">${kind === "tag" ? "#" : "@"}${ctx.escapeText(label)}</a>`;
};

export const mentionToText = (inl: Inline) => {
  const { kind, label } = (inl as { attrs: { kind: string; label: string } }).attrs;
  return `${kind === "tag" ? "#" : "@"}${label}`;
};

export const mentionFromMarkdownLink = (href: string, text: string) => {
  const m = parseMentionHref(href);
  if (!m) return null;
  return { type: "mention", attrs: { kind: m.kind, id: m.id, label: text.replace(m.kind === "tag" ? /^#/ : /^@/, "") } };
};
