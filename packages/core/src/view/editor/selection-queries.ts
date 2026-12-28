// Selection-derived lookups shared by the editor commands: the block ids a selection touches, the
// insertion point for a new top-level block, and the table cell / grid the caret sits in.
// Each reads the state it is handed, so callers pass the current state at call time.

import type { Registry } from "../../model/schema.js";
import { cellGridPosition, cellIdAt, cellPosition } from "../../store/table.js";
import type { EditorState, Point } from "../../store/types.js";

export function currentBlockIds(state: EditorState): string[] {
  const sel = state.selection;
  if (!sel) return [];
  if (sel.type === "block") return sel.ids;
  if (sel.type === "text") return [sel.anchor.blockId];
  return [];
}

/** The caret when the selection is one collapsed text point, else null. */
export function currentCaret(state: EditorState): Point | null {
  const sel = state.selection;
  return sel?.type === "text" && sel.anchor.blockId === sel.focus.blockId && sel.anchor.offset === sel.focus.offset ? sel.anchor : null;
}

/** Where insertBlock/insertTable place a fresh top-level block: right after the current selection's
 * (first) block, or at the doc's end when there's no selection. */
export function insertPosition(state: EditorState): { parentId: string | null; index: number } {
  const store = state.store;
  const anchorId = currentBlockIds(state)[0];
  let parentId: string | null = null;
  let index = store.rootIds.length;
  if (anchorId) {
    const rec = store.records.get(anchorId);
    parentId = rec?.parentId ?? null;
    const siblings = parentId ? (store.records.get(parentId)?.childIds ?? []) : store.rootIds;
    index = siblings.indexOf(anchorId) + 1;
  }
  return { parentId, index };
}

/** The tableCell the selection is "in" -- either a text caret whose own block IS a tableCell, or a
 * cells rectangle's anchor cell. Null when the selection isn't inside a table at all. */
export function currentCellId(state: EditorState, registry: Registry): string | null {
  const sel = state.selection;
  if (!sel) return null;
  if (sel.type === "text") {
    return state.store.records.get(sel.anchor.blockId)?.type === "tableCell" ? sel.anchor.blockId : null;
  }
  if (sel.type === "cells") return cellIdAt(state.store, registry, sel.tableId, sel.anchor[0], sel.anchor[1]);
  return null;
}

/** The current cell's own grid position (anchor row/col + span + table dimensions) -- moveRow/moveColumn's
 * own no-op-at-the-edge checks. */
export function currentGridPos(state: EditorState, registry: Registry) {
  const cellId = currentCellId(state, registry);
  return cellId ? cellGridPosition(state.store, registry, cellId) : null;
}

export function currentTableId(state: EditorState, registry: Registry): string | null {
  const sel = state.selection;
  if (sel?.type === "cells") return sel.tableId;
  const cellId = currentCellId(state, registry);
  return cellId ? (cellPosition(state.store, cellId)?.tableId ?? null) : null;
}
