// Page include block: shows an excerpt of another page. Only the page id is stored; the host adapter
// loads the excerpt and says whether the viewer may see it. The id is restricted to a safe charset so
// it can never carry a URL, and the excerpt is plain text, so an include never renders another include
// (no recursion can start inside the editor).
//
// Serde: markdown `[Include page ID]`, html `<div data-jul-editor-type="page-include" data-page-id="ID">`.
// Both keep the id only; the excerpt is host data, so markdown reports `page-include-excerpt` as lossy.
import { defineBlock, newId } from "@jul-editor/core";
import type { Block, Json } from "@jul-editor/core";
import type { SlashItem } from "../slash.js";

export const PAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export type PageIncludeResult =
  | { status: "ok"; title: string; excerpt: string }
  | { status: "forbidden" }
  | { status: "not-found" }
  | { status: "self" }
  | { status: "cycle" }
  | { status: "error" };

export interface PageIncludeAdapter {
  /** Loads the excerpt of `pageId`. `from` is the id of the page holding the block (for self and cycle checks). */
  load(pageId: string, signal: AbortSignal, from: string | undefined): Promise<PageIncludeResult>;
}

export function readPageId(props: Record<string, Json>): string {
  return typeof props.pageId === "string" && PAGE_ID_PATTERN.test(props.pageId) ? props.pageId : "";
}

export const pageIncludeBlock = defineBlock({
  type: "page-include",
  content: "none",
  children: "none",
  props: { pageId: "" },
  fromMarkdownBlock(token) {
    if (token.type !== "paragraph") return null;
    const m = /^\[Include page ([A-Za-z0-9_-]{1,64})\]$/.exec(token.text.trim());
    return m ? { id: newId(), type: "page-include", props: { pageId: m[1]! } } : null;
  },
  toMarkdown(block, ctx) {
    ctx.lossy("page-include-excerpt");
    return `[Include page ${readPageId(block.props)}]`;
  },
  toHTML(block, ctx) {
    return `<div data-jul-editor-type="page-include" data-page-id="${ctx.escapeAttr(readPageId(block.props))}"></div>`;
  },
  toText: (block, ctx) => "  ".repeat(ctx.indent) + `[Include page ${readPageId(block.props)}]`,
  fromHTML: {
    selector: 'div[data-jul-editor-type="page-include"]',
    parse(el): Block | null {
      const id = el.getAttribute("data-page-id") ?? "";
      return { id: newId(), type: "page-include", props: PAGE_ID_PATTERN.test(id) ? { pageId: id } : {} };
    },
  },
});

export const pageIncludeSlashItem: SlashItem = {
  id: "page-include",
  type: "page-include",
  title: "Include page",
  keywords: ["include", "embed", "excerpt", "transclude", "page", "문서 끌어오기", "끌어오기", "페이지 포함", "포함", "발췌"],
  create: () => ({ id: newId(), type: "page-include", props: {} }),
};
