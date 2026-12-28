import type { Registry } from "../../model/schema.js";
import { nearestIsolatingAncestor, spannedTopBlocks } from "../../store/store.js";
import type { Point, Selection as StoreSelection, Store } from "../../store/types.js";
import { BLOCK_ATTR, CONTENT_ATTR, ID_ATTR, VOID_ATTR, closestBlockId, findContentEl } from "../dom.js";
import { measureNode, pointFromDOM } from "./measure.js";

/** Options for readDOMSelection. */
export interface ReadDOMSelectionOptions {
  /** With the store, an end that lands on (or a drag that passes) a void block resolves to a 'block'
   * selection that includes the void, instead of being clamped back to the nearest text. */
  store?: Store;
  /** The selection comes from a pointer gesture (a drag, a shift-click). A non-collapsed end at
   * offset 0 of a later block (a drag into the gap below a block) highlights nothing there, so it is
   * clamped back to the end of the previous text block. Keyboard extension keeps it verbatim. */
  pointer?: boolean;
  /** With the store, keeps `pointer` from clamping across an isolating boundary (a drag from one
   * table cell to the start of the next one is a cell range, not text in the first cell). */
  registry?: Registry;
}

/** A void-inclusive selection may only replace whole siblings. The later end may not have children:
 * they follow its text, outside the range. The earlier end's children lie inside the range. */
export function safeVoidSelection(store: Store, aId: string, bId: string, fallback: Point): StoreSelection {
  const a = store.records.get(aId);
  const b = store.records.get(bId);
  if (!a || !b || a.parentId !== b.parentId) return { type: "text", anchor: fallback, focus: fallback };
  const ids = spannedTopBlocks(store, aId, bId);
  if (store.records.get(ids[ids.length - 1]!)!.childIds.length > 0) return { type: "text", anchor: fallback, focus: fallback };
  return { type: "block", ids };
}

function isVisibleVoid(el: HTMLElement, root: HTMLElement): boolean {
  const win = root.ownerDocument.defaultView;
  for (let node: HTMLElement | null = el; node && node !== root; node = node.parentElement) {
    if (win?.getComputedStyle(node).display === "none" || node.hidden) return false;
  }
  return true;
}

/** Reads the live DOM selection as a model Selection, or null when either end doesn't resolve
 * (e.g. selection is outside the editor, or entirely inside a void block). Returns a 'text'
 * selection, or (only with `options.store`) a 'block' selection when one end reaches a void. */
export function readDOMSelection(root: HTMLElement, options: ReadDOMSelectionOptions = {}): StoreSelection | null {
  const sel = root.ownerDocument.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.anchorNode || !sel.focusNode) return null;
  const { store } = options;
  let anchor = pointFromDOM(root, sel.anchorNode, sel.anchorOffset);
  let focus = pointFromDOM(root, sel.focusNode, sel.focusOffset);
  // A drag (or a shift-select) that ends at the very start of the NEXT block, or on a void block
  // (bookmark, image, chart, divider, ...), leaves the DOM boundary on a wrapper without a content
  // div, so the point does not resolve. An end on a void (or past one) takes the void in as a block
  // selection; otherwise clamp to the nearest text position on the side the selection came from.
  // An entirely unresolved selection (caret inside a void) stays null.
  if (!anchor && focus) {
    const end = resolveDanglingEnd(root, sel.anchorNode, sel.anchorOffset, focus, store);
    if (end && "voidId" in end) return safeVoidSelection(store!, end.voidId, focus.blockId, focus);
    anchor = end?.point ?? null;
  } else if (anchor && !focus) {
    const end = resolveDanglingEnd(root, sel.focusNode, sel.focusOffset, anchor, store);
    if (end && "voidId" in end) return safeVoidSelection(store!, anchor.blockId, end.voidId, anchor);
    focus = end?.point ?? null;
  }
  if (!anchor || !focus) return null;
  if (options.pointer && anchor.blockId !== focus.blockId) {
    const anchorEl = findContentEl(root, anchor.blockId);
    const focusEl = findContentEl(root, focus.blockId);
    if (anchorEl && focusEl) {
      const forward = !!(anchorEl.compareDocumentPosition(focusEl) & Node.DOCUMENT_POSITION_FOLLOWING);
      const [first, last, lastEl] = forward ? [anchor, focus, focusEl] : [focus, anchor, anchorEl];
      const iso = (id: string) => (store && options.registry ? nearestIsolatingAncestor(store, id, options.registry) : null);
      if (store && last.offset > 0 && iso(first.blockId) === iso(last.blockId)) {
        const firstEl = forward ? anchorEl : focusEl;
        const crossedVoid = Array.from(root.querySelectorAll<HTMLElement>(`[${VOID_ATTR}]`)).some((voidEl) =>
          isVisibleVoid(voidEl, root) && !!(firstEl.compareDocumentPosition(voidEl) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          !!(lastEl.compareDocumentPosition(voidEl) & Node.DOCUMENT_POSITION_PRECEDING));
        if (crossedVoid) return safeVoidSelection(store, first.blockId, last.blockId, anchor);
      }
      if (last.offset === 0 && iso(last.blockId) === iso(first.blockId)) {
        const end = resolveDanglingEnd(root, lastEl, 0, first, store);
        if (end && "voidId" in end) return safeVoidSelection(store!, first.blockId, end.voidId, anchor);
        if (end) {
          if (forward) focus = end.point;
          else anchor = end.point;
        }
      }
    }
  }
  return { type: "text", anchor, focus };
}

/** The block wrapper of the void block that contains (node), if any. */
function enclosingVoidWrapper(root: HTMLElement, node: Node): HTMLElement | null {
  let el: Node | null = node;
  while (el && el !== root) {
    if (el instanceof HTMLElement && el.hasAttribute(BLOCK_ATTR)) {
      return el.querySelector(`:scope > [${VOID_ATTR}]`) && !el.querySelector(`:scope > [${CONTENT_ATTR}]`) ? el : null;
    }
    el = el.parentNode;
  }
  return null;
}

/** Resolves a DOM boundary that sits outside every content div, given the selection's other
 * (resolved) end: `{ voidId }` when (with a store) the boundary lies on a void block or past one
 * that follows the other end -- the farthest such void -- else `{ point }`, the nearest text
 * position before/after the boundary. Null when nothing resolves. */
function resolveDanglingEnd(root: HTMLElement, node: Node, offset: number, other: Point, store: Store | undefined): { point: Point } | { voidId: string } | null {
  if (!root.contains(node)) return null;
  const at = root.ownerDocument.createRange();
  try {
    at.setStart(node, offset);
  } catch {
    return null;
  }
  at.collapse(true);
  const otherEl = findContentEl(root, other.blockId);
  const otherBefore = !otherEl || at.comparePoint(otherEl, 0) < 0; // the resolved end precedes the boundary
  const point = clampToText(root, at, otherBefore);
  if (store && otherEl) {
    const voidId = farthestVoid(root, at, node, otherEl, otherBefore, point);
    if (voidId) return { voidId };
  }
  return point ? { point } : null;
}

/** The void block between `otherEl` and the boundary (or holding the boundary) farthest from
 * `otherEl`, ignoring any void on the far side of the clamped text point (that text is then the
 * nearer end). Null when there is none. */
function farthestVoid(root: HTMLElement, at: Range, node: Node, otherEl: HTMLElement, otherBefore: boolean, point: Point | null): string | null {
  const holder = enclosingVoidWrapper(root, node);
  if (holder) return holder.getAttribute(ID_ATTR);
  const pointEl = point ? findContentEl(root, point.blockId) : null;
  let found: HTMLElement | null = null;
  for (const v of Array.from(root.querySelectorAll<HTMLElement>(`[${VOID_ATTR}]`))) {
    const wrapper = v.parentElement;
    if (!isVisibleVoid(v, root)) continue;
    if (!wrapper?.hasAttribute(BLOCK_ATTR) || wrapper.querySelector(`:scope > [${CONTENT_ATTR}]`)) continue;
    if (otherBefore) {
      // after otherEl, before the boundary, and after the clamped text point
      if (!(otherEl.compareDocumentPosition(wrapper) & Node.DOCUMENT_POSITION_FOLLOWING) || otherEl.contains(wrapper)) continue;
      if (at.comparePoint(wrapper, wrapper.childNodes.length) > 0) continue;
      if (pointEl && !(pointEl.compareDocumentPosition(wrapper) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      found = wrapper; // keep the last one (farthest from otherEl)
    } else {
      if (!(otherEl.compareDocumentPosition(wrapper) & Node.DOCUMENT_POSITION_PRECEDING) || wrapper.contains(otherEl)) continue;
      if (at.comparePoint(wrapper, 0) < 0) continue;
      if (pointEl && !(pointEl.compareDocumentPosition(wrapper) & Node.DOCUMENT_POSITION_PRECEDING)) continue;
      if (!found) found = wrapper; // the first one (farthest from otherEl)
    }
  }
  return found?.getAttribute(ID_ATTR) ?? null;
}

/** Nearest text-block position for a collapsed boundary `at` that sits outside every content div:
 * the end of the last content div ending before it when `otherBefore`, else the start of the first
 * one after it. Null when no such block exists. */
function clampToText(root: HTMLElement, at: Range, otherBefore: boolean): Point | null {
  const contents = Array.from(root.querySelectorAll<HTMLElement>(`[${CONTENT_ATTR}]`)).filter((el) => !el.closest(`[${VOID_ATTR}]`));
  let target: HTMLElement | undefined;
  if (otherBefore) {
    for (const el of contents) if (at.comparePoint(el, el.childNodes.length) < 0) target = el;
  } else target = contents.find((el) => at.comparePoint(el, 0) > 0);
  if (!target) return null;
  const blockId = closestBlockId(target, root);
  if (!blockId) return null;
  return { blockId, offset: otherBefore ? measureNode(target) : 0 };
}
