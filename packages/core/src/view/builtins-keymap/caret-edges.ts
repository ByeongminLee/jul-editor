// Caret and visual-line helpers for the built-in keymaps: first/last-line checks
// (DOM-measured when a live root exists, '\n'-based otherwise), and plain text of a block.

import { isText } from "../../model/canonical.js";
import type { Block } from "../../model/types.js";
import { findContentEl } from "../dom.js";
import { getCaretRect } from "../selection.js";

/** Whether `content`'s caret at `offset` sits on the cell's first
 * ("no preceding \n") or last ("no following \n") own model line -- a real
 * per-visual-line check would need the live DOM's own line-box layout, which
 * core has no access to headlessly. Good enough for ArrowUp/Down's "move to
 * the same column, adjacent row" (ties for the common single-line cell, and
 * degrades to "moves within the cell's own multi-line text first" for one
 * with an embedded '\n' -- upgrade to real line-box measurement if that ever
 * matters). */
function isFirstModelLine(text: string, offset: number): boolean {
  return !text.slice(0, offset).includes("\n");
}
function isLastModelLine(text: string, offset: number): boolean {
  return !text.slice(offset).includes("\n");
}

/** a REAL visual-line boundary check -- compares the live caret's own
 * DOMRect (getCaretRect, selection.ts) against the cell's content div's
 * bounding rect. Where `isFirstModelLine`/`isLastModelLine` only know about
 * '\n' characters, this also gets a wrapped (no '\n' at all, just long text)
 * multi-line cell right: the caret sitting on the wrapped line's own visual
 * top/bottom is what should decide "move to the adjacent row" vs "move
 * within this cell's own text". Returns null (caller falls back to the
 * '\n'-proxy) when there's nothing real to measure -- jsdom's
 * getBoundingClientRect is always all-zero (no layout engine at all), so a
 * zero-height rect on either side means "not a real browser layout", not
 * "caret is exactly at the edge". */
function isAtVisualEdge(root: HTMLElement, blockId: string, edge: "top" | "bottom"): boolean | null {
  if (!root) return null; // no live DOM root at all (e.g. a pure-model unit test's KeymapCtx) -- nothing to measure
  const contentEl = findContentEl(root, blockId);
  if (!contentEl) return null;
  const contentRect = contentEl.getBoundingClientRect();
  const caretRect = getCaretRect();
  if (!caretRect || contentRect.height === 0 || caretRect.height === 0) return null;
  const slack = caretRect.height / 2; // half a line's height of tolerance, same idea as a caret's own thickness
  return edge === "top" ? caretRect.top <= contentRect.top + slack : caretRect.bottom >= contentRect.bottom - slack;
}

export function isAtFirstLine(root: HTMLElement, blockId: string, text: string, offset: number): boolean {
  return isAtVisualEdge(root, blockId, "top") ?? isFirstModelLine(text, offset);
}
export function isAtLastLine(root: HTMLElement, blockId: string, text: string, offset: number): boolean {
  return isAtVisualEdge(root, blockId, "bottom") ?? isLastModelLine(text, offset);
}

export function plainText(content: Block["content"]): string {
  return (content ?? []).map((inl) => (isText(inl) ? inl.text : " ")).join("");
}
