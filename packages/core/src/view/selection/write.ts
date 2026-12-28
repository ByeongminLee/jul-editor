import type { Registry } from "../../model/schema.js";
import { nearestIsolatingAncestor } from "../../store/store.js";
import { cellGridPosition, tableGrid } from "../../store/table.js";
import type { Point, Selection as StoreSelection, Store } from "../../store/types.js";
import { CELL_SELECTED_ATTR, SELECTED_ATTR, findContentEl } from "../dom.js";
import type { BlockEls } from "../render.js";
import { domFromPoint, pointFromDOM } from "./measure.js";

function pointEq(a: Point, b: Point): boolean {
  return a.blockId === b.blockId && a.offset === b.offset;
}

/** Writes a model selection to the DOM. No-op (returns false) for non-'text'
 * selections (nothing to map to a caret yet), when either block's content
 * div is missing, or when the live DOM selection already maps to this exact
 * model selection -- callers must skip this entirely while composing
 *. `beforeWrite`, if given, runs synchronously right before the actual
 * native call, ONLY when a write is really about to happen -- the caller's
 * seam for `suppressOwnWrite()` (index.ts), which must not fire for a
 * no-op (the same class of bug was fixed for block/cells selections; an
 * always-a-no-op 'text' write needs the identical guard). Returns whether it
 * actually wrote. */
export function writeDOMSelection(root: HTMLElement, selection: StoreSelection | null, beforeWrite?: () => void): boolean {
  if (!selection || selection.type !== "text") return false;
  const domSel = root.ownerDocument.getSelection();
  if (!domSel) return false;

  // after our own text patch (render.ts's sameShape in-place
  // nodeValue update, or a plain native keystroke the browser already
  // positioned correctly), the live DOM selection often already maps to
  // this exact model selection -- mapping the CURRENT DOM selection back to
  // a Point (the same machinery readDOMSelection uses) and comparing is
  // O(this block's own content length), NOT O(document size), unlike
  // Selection.collapse/setBaseAndExtent's own native cost, which
  // profiling found scales with total document size (~1.7ms/call at 500
  // blocks, ~6.7ms/call at 5000 -- confirmed NOT caused by our attribute
  // writes and not fixable by CSS containment).
  // Skipping the call entirely when it
  // would be a no-op anyway is the only lever available here short of a
  // selection-architecture change.
  if (domSel.rangeCount > 0 && domSel.anchorNode && domSel.focusNode) {
    const curAnchor = pointFromDOM(root, domSel.anchorNode, domSel.anchorOffset);
    const curFocus = pointFromDOM(root, domSel.focusNode, domSel.focusOffset);
    if (curAnchor && curFocus && pointEq(curAnchor, selection.anchor) && pointEq(curFocus, selection.focus)) return false;
  }

  const anchorContent = findContentEl(root, selection.anchor.blockId);
  const focusContent = findContentEl(root, selection.focus.blockId);
  if (!anchorContent || !focusContent) return false;
  const a = domFromPoint(anchorContent, selection.anchor.offset);
  beforeWrite?.();
  // A collapsed selection is by far the common case (every plain keystroke)
  // -- Selection.collapse(node, offset) is the more direct native API for
  // it, vs. setBaseAndExtent's more general
  // two-endpoint form, needed only for an actual range.
  if (pointEq(selection.anchor, selection.focus)) {
    domSel.collapse(a.node, a.offset);
    return true;
  }
  const f = domFromPoint(focusContent, selection.focus.offset);
  domSel.setBaseAndExtent(a.node, a.offset, f.node, f.offset);
  return true;
}

/** Every tableCell id covered by a `cells` Selection's rectangle, or an empty
 * set for anything else. `store`/`registry` are optional (default to no cells
 * marked) so existing callers that don't have them on hand keep working
 * unchanged. resolved through `tableGrid` (grid coordinates), not raw
 * childIds indices -- a merged cell's covered positions must mark exactly the
 * cells the rectangle actually covers, not whatever sits at that childIds slot. */
function cellsSelectionIds(selection: StoreSelection | null, store: Store | undefined, registry: Registry | undefined): Set<string> {
  if (!store || !registry || selection?.type !== "cells") return new Set();
  const grid = tableGrid(store, registry, selection.tableId);
  const minR = Math.max(0, Math.min(selection.anchor[0], selection.focus[0]));
  const maxR = Math.max(selection.anchor[0], selection.focus[0]);
  const minC = Math.max(0, Math.min(selection.anchor[1], selection.focus[1]));
  const maxC = Math.max(selection.anchor[1], selection.focus[1]);
  const ids = new Set<string>();
  for (let row = minR; row <= maxR && row < grid.length; row++) {
    const cells = grid[row]!;
    for (let col = minC; col <= maxC && col < cells.length; col++) {
      const id = cells[col]?.cellId;
      if (id) ids.add(id);
    }
  }
  return ids;
}

// which ids were marked selected/cell-selected as of the last call, per
// view (keyed by that view's own `blockEls` map identity, so independent
// createView instances never share state and nothing needs explicit
// teardown -- a WeakMap entry dies with its blockEls map). Lets
// writeBlockSelectionAttrs touch only the ids that actually joined or left
// the selection instead of walking every rendered block every commit.
const prevSelectionAttrs = new WeakMap<Map<string, BlockEls>, { selected: Set<string>; cell: Set<string> }>();

/** Marks every block in a `block` Selection with `data-jul-editor-selected`, and
 * every tableCell covered by a `cells` Selection's rectangle with
 * `data-jul-editor-cell-selected` (both presence-only, no styles),
 * clearing whichever doesn't apply. `store`/`registry` are only
 * needed to resolve a `cells` selection's own cell ids; omit
 * them (existing callers) to skip cell marking entirely. */
export function writeBlockSelectionAttrs(blockEls: Map<string, BlockEls>, selection: StoreSelection | null, store?: Store, registry?: Registry): void {
  const selectedIds = selection?.type === "block" ? new Set(selection.ids) : new Set<string>();
  const cellIds = cellsSelectionIds(selection, store, registry);
  const prev = prevSelectionAttrs.get(blockEls) ?? { selected: new Set<string>(), cell: new Set<string>() };

  for (const id of prev.selected) if (!selectedIds.has(id)) blockEls.get(id)?.wrapper.removeAttribute(SELECTED_ATTR);
  for (const id of selectedIds) if (!prev.selected.has(id)) blockEls.get(id)?.wrapper.setAttribute(SELECTED_ATTR, "");
  for (const id of prev.cell) if (!cellIds.has(id)) blockEls.get(id)?.wrapper.removeAttribute(CELL_SELECTED_ATTR);
  for (const id of cellIds) if (!prev.cell.has(id)) blockEls.get(id)?.wrapper.setAttribute(CELL_SELECTED_ATTR, "");

  prevSelectionAttrs.set(blockEls, { selected: selectedIds, cell: cellIds });
}

// grid-aware (cellGridPosition), not raw childIds indices -- promoted
// via this into a `cells` Selection, whose (row, col) must be GRID
// coordinates everywhere else it's consumed (the table keymap, mergeCells,
// cellsSelectionIds above).
export function cellPosition(store: Store, registry: Registry, blockId: string): { tableId: string; row: number; col: number } | null {
  if (nearestIsolatingAncestor(store, blockId, registry) !== blockId) return null; // not itself a tableCell
  const pos = cellGridPosition(store, registry, blockId);
  if (!pos) return null;
  return { tableId: pos.tableId, row: pos.row, col: pos.col };
}
