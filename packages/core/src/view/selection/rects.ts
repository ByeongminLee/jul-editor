import type { Registry } from "../../model/schema.js";
import { nearestIsolatingAncestor, spannedTopBlocks } from "../../store/store.js";
import type { Selection as StoreSelection, Store } from "../../store/types.js";
import { cellPosition } from "./write.js";

/** Promotes a DOM-derived `text` selection that crosses an `isolating`
 * boundary: both endpoints inside the
 * same table's cells -> `cells`; anything else that crosses a boundary (e.g.
 * spans into/out of a table, or a future non-table isolating block) ->
 * `block` (the spanned top-level blocks). A same-block or no-boundary-crossed
 * selection passes through untouched. */
/** The live caret's DOMRect (collapsed to its start point) -- for positioning
 * a slash/mention menu. Null when there is no live selection. */
export function getCaretRect(): DOMRect | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0).cloneRange();
  range.collapse(true);
  const rects = range.getClientRects();
  return rects.length > 0 ? rects[0]! : range.getBoundingClientRect();
}

/** The live selection's full bounding DOMRect (for a BubbleMenu-style
 * consumer positioning against a possibly non-collapsed range). */
export function getSelectionRect(): DOMRect | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  return sel.getRangeAt(0).getBoundingClientRect();
}

export function promoteSelection(store: Store, registry: Registry, sel: StoreSelection): StoreSelection {
  if (sel.type !== "text" || sel.anchor.blockId === sel.focus.blockId) return sel;
  const columnOf = (id: string): string | null => {
    for (let cur: string | null = id; cur; cur = store.records.get(cur)?.parentId ?? null) {
      if (store.records.get(cur)?.type === "column") return cur;
    }
    return null;
  };
  const columnA = columnOf(sel.anchor.blockId);
  const columnB = columnOf(sel.focus.blockId);
  if (columnA !== columnB && (columnA || columnB)) return { type: "text", anchor: sel.anchor, focus: sel.anchor };
  const a = cellPosition(store, registry, sel.anchor.blockId);
  const b = cellPosition(store, registry, sel.focus.blockId);
  if (a && b && a.tableId === b.tableId) {
    return { type: "cells", tableId: a.tableId, anchor: [a.row, a.col], focus: [b.row, b.col] };
  }
  const isoA = nearestIsolatingAncestor(store, sel.anchor.blockId, registry);
  const isoB = nearestIsolatingAncestor(store, sel.focus.blockId, registry);
  if (isoA === isoB) return sel; // both null (ordinary cross-block text selection), or same non-cell isolating block
  return { type: "block", ids: spannedTopBlocks(store, sel.anchor.blockId, sel.focus.blockId) };
}
