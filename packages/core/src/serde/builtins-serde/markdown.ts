// Markdown (toMarkdown) hook bodies for the builtins, plus the list-item renderer they share.
import { getProp } from "../../model/canonical.js";
import type { RenderCtx } from "../../model/schema.js";
import type { Block } from "../../model/types.js";
import { CODE_TAB_PLACEHOLDER, EMPTY_MD_PLACEHOLDER, codeFence, isListItemType } from "../escape.js";
import { renderInlineListMd } from "../inline-md.js";
import { clampLevel, fencedJson, plainTextOf } from "./helpers.js";

function quotePrefix(text: string): string {
  if (text === "") return ">";
  return text
    .split("\n")
    .map((line) => (line === "" ? ">" : "> " + line))
    .join("\n");
}

export function renderListItemMd(block: Block, ctx: RenderCtx, marker: string, structuralWidth: number = marker.length): string {
  // an empty item's own line needs a placeholder --
  // otherwise a to-do's checkbox has no following \S (GFM's task-list regex
  // requires one, so it silently reverts to a plain bullet showing literal
  // "[x]" text) and, for any list item with a nested child, marked's own
  // continuation-line indentation math doesn't establish a real content
  // column on a wholly-blank first line, so the child is lifted out instead
  // of nested.
  const firstLine = marker + (ctx.inlines(block.content) || EMPTY_MD_PLACEHOLDER);
  if (!block.children || block.children.length === 0) return firstLine;
  const body = indentLines(ctx.children(), structuralWidth);
  // a nested SUBLIST (the item's children are themselves list items)
  // joins tight -- no blank line before it -- same as sibling list items;
  // anything else nested (a paragraph, codeBlock, ...) keeps the blank line
  // (that item genuinely has more than one block of content, which is what
  // makes an enclosing list "loose" in the first place).
  const tight = isListItemType(block.children[0]!.type);
  return tight ? `${firstLine}\n${body}` : `${firstLine}\n\n${body}`;
}

function indentLines(text: string, width: number): string {
  const p = " ".repeat(width);
  return text
    .split("\n")
    .map((line) => (line === "" ? "" : p + line))
    .join("\n");
}

export const headingToMarkdown = (block: Block, ctx: RenderCtx) => {
  // ATX headings are a single physical line -- a raw embedded
  // hard break (ctx.inlines would leave it as a literal "\n") truncates the
  // heading right there and turns the rest into a following paragraph. `<br>`
  // stays inline HTML on the same physical line; from-markdown.ts reads it
  // back as a "\n" text run (see inlineTokensToInlines's "html" case), and
  // ctx.inlines' own line-start escaping doesn't apply here (heading text
  // never starts a physical line -- "# " already does), so this renders the
  // inline list directly instead.
  const level = clampLevel(getProp(block, "level", ctx.registry));
  const raw = renderInlineListMd(block.content, ctx.registry, ctx).trim();
  return "#".repeat(level) + " " + raw.replace(/\n/g, "<br>");
};

export const quoteToMarkdown = (block: Block, ctx: RenderCtx) => {
  // an empty own-content with a real first child must still get
  // its OWN line (a placeholder when empty) -- otherwise from-markdown.ts's
  // "promote the first paragraph to the quote's own content" rule (mirroring
  // marked's own blockquote shape) swallows that first child as if it WERE
  // the quote's content, losing the content/children distinction.
  const own = ctx.inlines(block.content) || EMPTY_MD_PLACEHOLDER;
  const childMd = block.children && block.children.length ? ctx.children() : "";
  const parts = childMd !== "" ? [own, childMd] : [own];
  return quotePrefix(parts.join("\n\n"));
};

export const codeBlockToMarkdown = (block: Block, ctx: RenderCtx) => {
  const lang = String(getProp(block, "language", ctx.registry) ?? "");
  // Design decision: diagram reclaimed the plain "mermaid" fence (see
  // diagram.toMarkdown above) -- a codeBlock tagged "mermaid" round-trips as
  // a diagram block instead, so that type change is reported lossy rather
  // than silently happening.
  if (lang === "mermaid") ctx.lossy("mermaid-code-becomes-diagram");
  const raw = plainTextOf(block.content);
  const fence = codeFence(raw);
  // only swap tabs for the placeholder when this code block will
  // actually be nested (indented) under a list item/quote -- see
  // CODE_TAB_PLACEHOLDER's own comment for why a real tab can't survive that.
  // A top-level code block keeps its tabs literal (nothing mangles them).
  const text = ctx.indent > 0 ? raw.replace(/\t/g, CODE_TAB_PLACEHOLDER) : raw;
  return `${fence}${lang}\n${text}\n${fence}`;
};

export const todoListItemToMarkdown = (block: Block, ctx: RenderCtx) => {
  const checked = getProp<boolean>(block, "checked", ctx.registry);
  // Structural indent for nested content is the *bullet's* width ("- "), not
  // the visual "- [ ] "/"- [x] " prefix width: GFM task checkboxes are
  // inline content after a plain bullet marker, not part of the block
  // marker itself.
  return renderListItemMd(block, ctx, checked ? "- [x] " : "- [ ] ", 2);
};

export const chartToMarkdown = (block: Block, ctx: RenderCtx) => {
  if (ctx.strict) ctx.lossy("jul-editor-extension");
  return fencedJson(block, "jul-editor-chart");
};

export const diagramToMarkdown = (block: Block, ctx: RenderCtx) => {
  const code = String(getProp(block, "code", ctx.registry) ?? "");
  const fence = codeFence(code);
  return `${fence}mermaid\n${code}\n${fence}`;
};
