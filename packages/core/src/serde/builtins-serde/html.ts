// HTML (toHTML) hook bodies for the builtins, plus the list-item renderer they share.
import { getProp } from "../../model/canonical.js";
import type { RenderCtx } from "../../model/schema.js";
import type { Block } from "../../model/types.js";
import { clampLevel, plainTextOf } from "./helpers.js";

export function renderListItemHtml(block: Block, ctx: RenderCtx, checkboxHtml: string): string {
  const nested = block.children && block.children.length ? ctx.children() : "";
  return `<li data-jul-editor-type="${block.type}">${checkboxHtml}${ctx.inlines(block.content)}${nested}</li>`;
}

export const headingToHtml = (block: Block, ctx: RenderCtx) => {
  const level = clampLevel(getProp(block, "level", ctx.registry));
  return `<h${level} data-jul-editor-type="heading">${ctx.inlines(block.content)}</h${level}>`;
};

export const quoteToHtml = (block: Block, ctx: RenderCtx) => {
  const own = block.content && block.content.length ? `<p data-jul-editor-type="paragraph">${ctx.inlines(block.content)}</p>` : "";
  const kids = block.children && block.children.length ? ctx.children() : "";
  return `<blockquote data-jul-editor-type="quote">${own}${kids}</blockquote>`;
};

export const codeBlockToHtml = (block: Block, ctx: RenderCtx) => {
  const lang = String(getProp(block, "language", ctx.registry) ?? "");
  const text = plainTextOf(block.content);
  const cls = lang ? ` class="language-${ctx.escapeAttr(lang)}"` : "";
  return `<pre data-jul-editor-type="codeBlock"><code${cls}>${ctx.escapeText(text)}</code></pre>`;
};

export const todoListItemToHtml = (block: Block, ctx: RenderCtx) => {
  const checked = getProp<boolean>(block, "checked", ctx.registry);
  const checkbox = `<input type="checkbox" disabled${checked ? " checked" : ""}> `;
  return renderListItemHtml(block, ctx, checkbox);
};
