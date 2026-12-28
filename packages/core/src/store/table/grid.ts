import type { Registry } from "../../model/schema.js";
import { spanGrid } from "../../model/table-grid.js";
import type { Store } from "../types.js";
import { cellPosition } from "./position.js";
import { cellSpan } from "./shared.js";

export interface GridCell {
  cellId: string;
  /** The cell's own top-left ANCHOR position -- equals [r, c] itself exactly
   * when `isAnchor` is true. */
  anchor: [number, number];
  isAnchor: boolean;
  colspan: number;
  rowspan: number;
  /** The cell's own `width` prop (px), read by the column width rule (model/column-width.ts). */
  width?: number;
}

/** Computes a table's logical rows x cols grid (HTML table layout algorithm):
 * every position gets EITHER the anchor cell that starts there, or the
 * anchor cell of whichever earlier cell's colspan/rowspan covers it, or null
 * (a genuine hole -- a ragged/invalid row nothing covers). Pure/read-only;
 * the table's own current (possibly not-yet-repaired) structure is trusted
 * as-is, spans are clamped defensively (`clampSpan`) so a corrupt doc can
 * never make this loop or blow past the table's actual row count. */
export function tableGrid(store: Store, registry: Registry, tableId: string): (GridCell | null)[][] {
  const table = store.records.get(tableId);
  if (!table) return [];
  return spanGrid(table.childIds.length, (r, visit) => {
    for (const cellId of store.records.get(table.childIds[r]!)?.childIds ?? []) {
      const rec = store.records.get(cellId);
      const w = rec?.props.width;
      visit({ id: cellId, colspan: cellSpan(rec, "colspan", registry), rowspan: cellSpan(rec, "rowspan", registry), width: typeof w === "number" && Number.isFinite(w) ? w : undefined });
    }
  });
}

/** Count of DISTINCT anchor cells in `row` (one grid row of `tableGrid`,
 * or `blockTableGrid`) at columns strictly before `col` -- exactly that
 * row's childIds index a cell landing at grid column `col` would get (every
 * covered position has no childIds entry of its own, so childIds order is
 * always anchor left-to-right grid-column order). */
export function countAnchorsBefore(row: readonly ({ isAnchor: boolean } | null)[] | undefined, col: number): number {
  if (!row) return 0;
  let n = 0;
  for (let c = 0; c < col && c < row.length; c++) if (row[c]?.isAnchor) n++;
  return n;
}

export interface GridPos {
  tableId: string;
  rowId: string;
  /** This cell's own ANCHOR row/col (grid coordinates, span-aware). */
  row: number;
  col: number;
  /** Total grid rows/cols of the table. */
  rows: number;
  cols: number;
  colspan: number;
  rowspan: number;
}

/** Span-aware counterpart of `cellPosition`: resolves `cellId`'s ANCHOR
 * position in the table's actual GRID (not its raw childIds index) --
 * needed by every grid-aware op that must reason about covered positions
 * (merge/split/move, and the grid-aware add/delete row|column below). Null
 * for the same cases `cellPosition` returns null for. */
export function cellGridPosition(store: Store, registry: Registry, cellId: string): GridPos | null {
  const basic = cellPosition(store, cellId);
  if (!basic) return null;
  const grid = tableGrid(store, registry, basic.tableId);
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r]!;
    for (let c = 0; c < row.length; c++) {
      const g = row[c];
      if (g && g.isAnchor && g.cellId === cellId) {
        return { tableId: basic.tableId, rowId: basic.rowId, row: r, col: c, rows: grid.length, cols: row.length, colspan: g.colspan, rowspan: g.rowspan };
      }
    }
  }
  return null;
}

/** True when any rowspan>1 cell's own vertical extent intersects
 * [rangeMin,rangeMax] -- moving (or reordering past) a row inside that range
 * would tear the merge apart. */
export function rowSpanCrossesRange(grid: (GridCell | null)[][], rangeMin: number, rangeMax: number): boolean {
  for (const row of grid) {
    for (const g of row) {
      if (g?.isAnchor && g.rowspan > 1) {
        const spanEnd = g.anchor[0] + g.rowspan - 1;
        if (g.anchor[0] <= rangeMax && spanEnd >= rangeMin) return true;
      }
    }
  }
  return false;
}

/** Column counterpart of `rowSpanCrossesRange`. */
export function colSpanCrossesRange(grid: (GridCell | null)[][], rangeMin: number, rangeMax: number): boolean {
  for (const row of grid) {
    for (const g of row) {
      if (g?.isAnchor && g.colspan > 1) {
        const spanEnd = g.anchor[1] + g.colspan - 1;
        if (g.anchor[1] <= rangeMax && spanEnd >= rangeMin) return true;
      }
    }
  }
  return false;
}

// grid-aware (not raw childIds indices) -- a `cells` Selection's own
// (row, col) is always a GRID position (promoteSelection/the table keymap
// build it from cellGridPosition/tableGrid), so every reader of one must
// resolve it back through the same grid, or a merged cell's covered
// positions land on the wrong childIds-index neighbor.
export function cellIdAt(store: Store, registry: Registry, tableId: string, row: number, col: number): string | null {
  return tableGrid(store, registry, tableId)[row]?.[col]?.cellId ?? null;
}
