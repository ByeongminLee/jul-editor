import { columnWidthHolder, singleColumnCells } from "../../model/column-width.js";
import type { Registry } from "../../model/schema.js";
import type { Op, Point, Store } from "../types.js";
import { tableGrid } from "./grid.js";
import type { GridCell } from "./grid.js";
import type { TableOpResult } from "./shared.js";

// ---- column width -----------------------------------------------------------
// Rule: model/column-width.ts. A column's width is the `width` prop of its topmost
// single-column cell that has one. Setting writes there; structure ops that remove
// or widen that cell hand the value to the next single-column cell in the same batch.

export const COLUMN_WIDTH_MIN = 48;
export const COLUMN_WIDTH_MAX = 1200;

/** Clamps a width to [COLUMN_WIDTH_MIN, COLUMN_WIDTH_MAX]; null for a non-finite number. */
export function clampColumnWidth(px: number): number | null {
  if (typeof px !== "number" || !Number.isFinite(px)) return null;
  return Math.min(COLUMN_WIDTH_MAX, Math.max(COLUMN_WIDTH_MIN, Math.round(px)));
}

/** Sets grid column `col`'s width. The cell that already provides it keeps the value; otherwise the
 * topmost single-column cell of the column does. Any other width in that column is cleared in the
 * same batch. Null when the column is outside the grid, the value is not a finite number, or the
 * column has no single-column cell at all (no handle, so nothing to set). */
export function buildColumnWidthOps(store: Store, registry: Registry, tableId: string, col: number, px: number): TableOpResult | null {
  const value = clampColumnWidth(px);
  if (value === null) return null;
  const grid = tableGrid(store, registry, tableId);
  const holder = columnWidthHolder(grid, col) ?? singleColumnCells(grid, col)[0];
  if (!holder) return null;
  const ops: Op[] = [{ type: "setProps", id: holder.cellId, patch: { width: value } }];
  const others = new Set<string>();
  for (const row of grid) {
    const g = row[col];
    if (g && g.cellId !== holder.cellId && g.width !== undefined) others.add(g.cellId);
  }
  for (const id of others) ops.push({ type: "setProps", id, patch: { width: undefined } });
  const caret: Point = { blockId: holder.cellId, offset: 0 };
  return { ops, selection: { type: "text", anchor: caret, focus: caret } };
}

/** Clears every `width` in the table in one op batch; null when none is set. */
export function buildResetColumnWidthsOps(store: Store, _registry: Registry, tableId: string): TableOpResult | null {
  const table = store.records.get(tableId);
  if (!table) return null;
  const ops: Op[] = [];
  for (const rowId of table.childIds) {
    for (const cellId of store.records.get(rowId)?.childIds ?? []) {
      if (store.records.get(cellId)?.props.width !== undefined) ops.push({ type: "setProps", id: cellId, patch: { width: undefined } });
    }
  }
  if (ops.length === 0) return null;
  return { ops, selection: null };
}

/** Grid columns from..to inclusive. */
export function columnRange(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

/** Hands each listed column's width off the cells that are about to go (`gone`: removed) or stop
 * spanning one column (`spanned`), onto the topmost single-column cell of that column that stays.
 * Reads the PRE-op `grid`; the ops are appended to `ops` in the same batch. Returns the [column, width]
 * pairs that found no cell in it. */
export function handWidthsOver(grid: (GridCell | null)[][], cols: number[], gone: ReadonlySet<string>, spanned: ReadonlySet<string>, ops: Op[]): [number, number][] {
  const left: [number, number][] = [];
  for (const c of cols) {
    const holder = columnWidthHolder(grid, c);
    if (!holder || (!gone.has(holder.cellId) && !spanned.has(holder.cellId))) continue;
    const target = singleColumnCells(grid, c).find((g) => !gone.has(g.cellId) && !spanned.has(g.cellId));
    if (holder.width === undefined) continue;
    if (target) ops.push({ type: "setProps", id: target.cellId, patch: { width: holder.width } });
    else left.push([c, holder.width]);
  }
  return left;
}
