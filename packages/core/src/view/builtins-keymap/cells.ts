// Cells-selection movement for the table keymap: grow (Shift-Arrow) or collapse (Arrow) the rectangle.

import { tableGrid } from "../../store/table.js";
import type { Point } from "../../store/types.js";
import type { Keymap } from "../keymap.js";

/** Moves a `cells` Selection's own `focus` corner by (dRow, dCol), keeping
 * `anchor` fixed -- clamped to the table's actual GRID bounds (`tableGrid`,
 * span-aware: a merged cell's own colspan/rowspan can make a row narrower
 * than the table's own full width, so the row's own childIds length is NOT
 * the right bound) (a no-op, not a clamp-and-move, when the step
 * would leave the table entirely, same boundary style as
 * collapseCellsSelection's row/col clamping just below). */
export function extendCellsSelection(ctx: Parameters<Keymap[string]>[0], dRow: number, dCol: number): boolean {
  const sel = ctx.state.selection;
  if (!sel || sel.type !== "cells") return false;
  const grid = tableGrid(ctx.state.store, ctx.registry, sel.tableId);
  const [fr, fc] = sel.focus;
  const targetRow = fr + dRow;
  const targetCol = fc + dCol;
  if (targetRow < 0 || targetRow >= grid.length) return false;
  const rowArr = grid[targetRow] ?? [];
  if (targetCol < 0 || targetCol >= rowArr.length || !rowArr[targetCol]) return false;
  ctx.dispatch((tx) => tx.setSelection({ type: "cells", tableId: sel.tableId, anchor: sel.anchor, focus: [targetRow, targetCol] }));
  return true;
}

export function collapseCellsSelection(ctx: Parameters<Keymap[string]>[0], dRow: number, dCol: number): boolean {
  const sel = ctx.state.selection;
  if (!sel || sel.type !== "cells") return false;
  const grid = tableGrid(ctx.state.store, ctx.registry, sel.tableId);
  if (grid.length === 0) return false;
  const [fr, fc] = sel.focus;
  const targetRow = Math.max(0, Math.min(grid.length - 1, fr + dRow));
  const rowArr = grid[targetRow] ?? [];
  const targetCol = Math.max(0, Math.min(rowArr.length - 1, fc + dCol));
  const cellId = rowArr[targetCol]?.cellId ?? null;
  if (!cellId) return false;
  const caret: Point = { blockId: cellId, offset: 0 };
  ctx.dispatch((tx) => tx.setSelection({ type: "text", anchor: caret, focus: caret }));
  return true;
}
