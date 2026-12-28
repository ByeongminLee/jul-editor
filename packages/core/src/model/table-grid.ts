// The one table grid. Every reader of a table's rows x cols grid goes
// through spanGrid: the store (tableGrid, which the live editor's placement uses), serde
// (export) and the read-only view (tableLayoutOf). HTML table layout algorithm: a cell
// takes the first free column of its row, a position covered by a span is represented
// by the anchor cell covering it, and a position nothing covers is null (a hole).

import { getProp } from "./canonical.js";
import { columnWidths } from "./column-width.js";
import type { Registry } from "./schema.js";
import type { Block } from "./types.js";

const MAX_SPAN = 100;

/** A colspan/rowspan clamped to a sane, always-positive integer (a corrupt doc could otherwise make the grid loop or blow up). */
export function clampSpan(n: number | undefined): number {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 1) return 1;
  return Math.min(Math.floor(n), MAX_SPAN);
}

export interface SpanCellInput {
  id: string;
  colspan: number;
  rowspan: number;
  /** the cell's own width prop (px), when it has one. */
  width?: number;
}

export interface SpanCell {
  cellId: string;
  /** The cell's own top-left ANCHOR position; equals [r, c] itself when isAnchor. */
  anchor: [number, number];
  isAnchor: boolean;
  colspan: number;
  rowspan: number;
  width?: number;
}

/** The rows x cols grid of a table. `eachCell(r, visit)` calls `visit` for each cell of row `r` in order (callback form: no per-row arrays on the hot path).
 * `grid[r][c]` is the cell at that position, or null for a hole. */
export function spanGrid(rowCount: number, eachCell: (r: number, visit: (cell: SpanCellInput) => void) => void): (SpanCell | null)[][] {
  const grid: (SpanCell | null)[][] = [];
  for (let r = 0; r < rowCount; r++) {
    grid[r] ??= [];
    let col = 0;
    eachCell(r, (cell) => {
      const row = grid[r]!;
      while (row[col]) col++;
      const colspan = clampSpan(cell.colspan);
      const rowspan = Math.min(clampSpan(cell.rowspan), rowCount - r);
      for (let rr = r; rr < r + rowspan; rr++) {
        const target = (grid[rr] ??= []);
        for (let cc = col; cc < col + colspan; cc++) {
          target[cc] = { cellId: cell.id, anchor: [r, col], isAnchor: rr === r && cc === col, colspan, rowspan, width: cell.width };
        }
      }
      col += colspan;
    });
  }
  const width = grid.reduce((m, row) => Math.max(m, row.length), 0);
  for (const row of grid) for (let c = 0; c < width; c++) if (row[c] === undefined) row[c] = null;
  return grid;
}

export interface TableLayout {
  /** One grid track per column: "88px auto". */
  tracks: string;
  /** Column widths (px), null = automatic. */
  widths: (number | null)[];
  /** Where each anchor cell sits: 0-based row and column, and its spans. */
  placements: Map<string, { row: number; col: number; colspan: number; rowspan: number }>;
}

/** The layout of a table Block tree, for the read-only view. Same grid as the store's tableGrid. */
export function tableLayoutOf(table: Block, registry: Registry): TableLayout {
  const rows = table.children ?? [];
  const grid = spanGrid(rows.length, (r, visit) => {
    for (const cell of rows[r]!.children ?? []) {
      visit({
        id: cell.id,
        colspan: getProp<number>(cell, "colspan", registry) ?? 1,
        rowspan: getProp<number>(cell, "rowspan", registry) ?? 1,
        width: typeof cell.props.width === "number" && Number.isFinite(cell.props.width) ? cell.props.width : undefined,
      });
    }
  });
  const placements = new Map<string, { row: number; col: number; colspan: number; rowspan: number }>();
  grid.forEach((row, r) => row.forEach((g, c) => {
    if (g?.isAnchor) placements.set(g.cellId, { row: r, col: c, colspan: g.colspan, rowspan: g.rowspan });
  }));
  const widths = columnWidths(grid);
  return { tracks: widths.map((w) => (w === null ? "auto" : `${w}px`)).join(" "), widths, placements };
}
