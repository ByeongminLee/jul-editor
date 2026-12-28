// Shared pure helpers for the builtins serde hooks (builtins-serde.ts registers them).
import { canonicalStringify, isText } from "../../model/canonical.js";
import type { RenderCtx } from "../../model/schema.js";
import type { Block, Inline } from "../../model/types.js";
import { codeFence } from "../escape.js";

export function clampLevel(n: unknown): number {
  return Math.min(6, Math.max(1, Number(n ?? 1)));
}

export function plainTextOf(content: Inline[] | undefined): string {
  return (content ?? []).map((inl) => (isText(inl) ? inl.text : "")).join("");
}

export function pad(ctx: RenderCtx): string {
  return "  ".repeat(ctx.indent);
}

// paragraph/heading/quote/list items all render as "own line, then (if any)
// nested children at depth + 1" in plain text -- identical for all of them.
export function defaultToText(block: Block, ctx: RenderCtx): string {
  const own = pad(ctx) + ctx.inlines(block.content);
  if (!block.children || block.children.length === 0) return own;
  return own + "\n" + ctx.children();
}

export function voidFigureHtml(block: Block, ctx: RenderCtx): string {
  return `<figure data-jul-editor-type="${block.type}" data-jul-editor-props="${ctx.escapeAttr(canonicalStringify(block.props))}"></figure>`;
}

export function fencedJson(block: Block, lang: string): string {
  const json = canonicalStringify(block.props);
  const fence = codeFence(json);
  return `${fence}${lang}\n${json}\n${fence}`;
}
