import type { Point } from "../../store/types.js";
import { BLOCK_ATTR, CONTENT_ATTR, ID_ATTR, MENTION_ATTR, MENTION_SHOWN_ATTR, WIDGET_ATTR, closestBlockId, closestContentEl } from "../dom.js";

export function measureNode(n: Node): number {
  if (n.nodeType === Node.TEXT_NODE) return n.nodeValue?.length ?? 0;
  if (n.nodeType !== Node.ELEMENT_NODE) return 0;
  const el = n as HTMLElement;
  if (el.tagName === "BR" || el.hasAttribute(WIDGET_ATTR)) return 0;
  if (el.hasAttribute(MENTION_ATTR)) return 1;
  let sum = 0;
  for (const c of Array.from(el.childNodes)) sum += measureNode(c);
  return sum;
}

/** Offset (in code units) of a DOM boundary point (node, offset) within its
 * enclosing content div. A boundary strictly inside a mention span clamps to
 * "before" (at the span's very first child) or "after" it. */
function measureBefore(contentEl: HTMLElement, targetNode: Node, targetOffset: number): number | null {
  let total = 0;
  let result: number | null = null;
  function walk(n: Node): boolean {
    if (n === targetNode && n.nodeType === Node.ELEMENT_NODE && (n as Element).hasAttribute(MENTION_ATTR)) {
      result = total + (targetOffset > 0 ? 1 : 0);
      return true;
    }
    if (n === targetNode) {
      if (n.nodeType === Node.TEXT_NODE) {
        result = total + targetOffset;
      } else {
        const kids = Array.from(n.childNodes);
        for (let i = 0; i < targetOffset && i < kids.length; i++) total += measureNode(kids[i]!);
        result = total;
      }
      return true;
    }
    if (n.nodeType === Node.TEXT_NODE) {
      total += n.nodeValue?.length ?? 0;
      return false;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return false;
    const el = n as HTMLElement;
    if (el.tagName === "BR" || el.hasAttribute(WIDGET_ATTR)) return false;
    if (el.hasAttribute(MENTION_ATTR)) {
      if (el.contains(targetNode)) {
        const atStart = targetOffset === 0 && targetNode === el.firstChild;
        const label = el.getAttribute(MENTION_SHOWN_ATTR) ?? el.textContent ?? "";
        const appended = targetNode === el.firstChild && targetNode.nodeType === Node.TEXT_NODE && (targetNode.nodeValue ?? "").startsWith(label)
          ? Math.max(0, targetOffset - label.length) : 0;
        result = total + (atStart ? 0 : 1 + appended);
        return true;
      }
      total += 1;
      return false;
    }
    for (const c of Array.from(el.childNodes)) {
      if (walk(c)) return true;
    }
    return false;
  }
  walk(contentEl);
  return result;
}

export function pointFromDOM(root: HTMLElement, node: Node, offset: number): Point | null {
  if (!root.contains(node)) return null;
  // A boundary on a text block's own wrapper (a click on an empty block's padding can leave the caret
  // at (wrapper, 0)) maps to the edge of that block's content div next to it.
  if (node.nodeType === Node.ELEMENT_NODE && (node as Element).hasAttribute(BLOCK_ATTR)) {
    const wrapper = node as HTMLElement;
    const content = wrapper.querySelector<HTMLElement>(`:scope > [${CONTENT_ATTR}]`);
    const blockId = wrapper.getAttribute(ID_ATTR);
    if (!content || !blockId) return null;
    const index = Array.prototype.indexOf.call(node.childNodes, content) as number;
    if (offset <= index) return { blockId, offset: 0 };
    if (offset === index + 1) return { blockId, offset: measureNode(content) };
    return null;
  }
  const contentEl = closestContentEl(node, root);
  const blockId = closestBlockId(node, root);
  if (!contentEl || !blockId) return null;
  const measured = measureBefore(contentEl, node, offset);
  if (measured === null) return null;
  return { blockId, offset: measured };
}

/** Reverse of pointFromDOM: a code-unit offset -> a DOM boundary point inside
 * `contentEl`. Falls back to (contentEl, contentEl.childNodes.length) when the
 * offset is at or past the end (also covers the empty-content placeholder case). */
export function domFromPoint(contentEl: HTMLElement, offset: number): { node: Node; offset: number } {
  let remaining = offset;
  function indexIn(parent: Node, child: Node): number {
    return Array.prototype.indexOf.call(parent.childNodes, child);
  }
  function walk(n: Node): { node: Node; offset: number } | null {
    if (n.nodeType === Node.TEXT_NODE) {
      const len = n.nodeValue?.length ?? 0;
      if (remaining <= len) return { node: n, offset: remaining };
      remaining -= len;
      return null;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return null;
    const el = n as HTMLElement;
    if (el.tagName === "BR" || el.hasAttribute(WIDGET_ATTR)) return null;
    if (el.hasAttribute(MENTION_ATTR)) {
      if (remaining <= 0) return { node: el.parentNode!, offset: indexIn(el.parentNode!, el) };
      remaining -= 1;
      if (remaining <= 0) return { node: el.parentNode!, offset: indexIn(el.parentNode!, el) + 1 };
      return null;
    }
    for (const c of Array.from(el.childNodes)) {
      const r = walk(c);
      if (r) return r;
    }
    return null;
  }
  const topLevel = Array.from(contentEl.childNodes);
  for (const child of topLevel) {
    const r = walk(child);
    if (r) return r;
  }
  // Fell through everything (offset at or past the end): land right before a
  // trailing placeholder/newline <br> if there is one, else after the last child.
  const brIndex = topLevel.findIndex((c) => c.nodeType === Node.ELEMENT_NODE && (c as HTMLElement).tagName === "BR");
  return { node: contentEl, offset: brIndex >= 0 ? brIndex : topLevel.length };
}
