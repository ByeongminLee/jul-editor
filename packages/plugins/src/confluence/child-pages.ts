// Child pages block: a void block that lists the sub-pages of the current page. The editor knows
// nothing about pages, so the host supplies the list through a ChildPagesAdapter. The block stores
// only its depth (how many levels of descendants to show); the list itself is never persisted.
//
// Serde: markdown `[Child pages depth=N]` (read back by fromMarkdownBlock), html
// `<div data-jul-editor-type="child-pages" data-depth="N">`. Both keep the depth only: the list is host
// data. Markdown reports it as lossy (`child-pages-list`).
import { defineBlock, newId } from "@jul-editor/core";
import type { Block, Json } from "@jul-editor/core";
import type { SlashItem } from "../slash.js";

export const CHILD_PAGE_DEPTHS = [1, 2, 3] as const;
export type ChildPageDepth = (typeof CHILD_PAGE_DEPTHS)[number];

/** One listed page. `depth` is 1 for a direct child, 2 for a grandchild, and so on. */
export interface ChildPageItem {
  id: string;
  title: string;
  depth: number;
  /** Optional link target. Only "/..." paths and http(s) URLs are rendered as links. */
  href?: string;
}

export interface ChildPagesAdapter {
  /** Returns every descendant of the page this block sits in (any depth). The view filters by the block's depth. */
  load(blockId: string, signal: AbortSignal): Promise<ChildPageItem[]>;
}

export function readChildPagesDepth(props: Record<string, Json>): ChildPageDepth {
  const n = Math.floor(Number(props.depth));
  return n === 2 || n === 3 ? n : 1;
}

export const childPagesBlock = defineBlock({
  type: "child-pages",
  content: "none",
  children: "none",
  props: { depth: 1 },
  fromMarkdownBlock(token) {
    if (token.type !== "paragraph") return null;
    const m = /^\[Child pages depth=([1-3])\]$/i.exec(token.text.trim());
    if (!m) return null;
    const props: Record<string, Json> = Number(m[1]) === 1 ? {} : { depth: Number(m[1]) };
    return { id: newId(), type: "child-pages", props };
  },
  toMarkdown(block, ctx) {
    ctx.lossy("child-pages-list");
    return `[Child pages depth=${readChildPagesDepth(block.props)}]`;
  },
  toHTML(block, ctx) {
    return `<div data-jul-editor-type="child-pages" data-depth="${readChildPagesDepth(block.props)}"></div>`;
  },
  toText: (block, ctx) => "  ".repeat(ctx.indent) + `[Child pages depth=${readChildPagesDepth(block.props)}]`,
  fromHTML: {
    selector: 'div[data-jul-editor-type="child-pages"]',
    parse(el): Block {
      const n = Number(el.getAttribute("data-depth"));
      return { id: newId(), type: "child-pages", props: n === 2 || n === 3 ? { depth: n } : {} };
    },
  },
});

export const childPagesSlashItem: SlashItem = {
  id: "child-pages",
  type: "child-pages",
  title: "Child pages",
  keywords: ["child", "children", "subpages", "sub pages", "pages", "list", "하위", "하위 페이지", "하위 문서", "자식 페이지", "목록"],
  create: () => ({ id: newId(), type: "child-pages", props: {} }),
};
