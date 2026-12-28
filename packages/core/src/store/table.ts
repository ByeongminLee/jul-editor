// Table structure commands: insertTable / add-or-delete row|column / deleteTable
// / toggleHeaderRow, plus merge/split cells and move row/column.
// Pure builder functions (store in, Op[]+resulting selection out) in the same
// style as edits.ts -- wired onto Transaction by transaction.ts, and onto
// editor.commands by editor.ts.
//
// Grid model: a tableRow's childIds list ONLY the cells that are their
// own ANCHOR (top-left corner of their own colspan x rowspan box) -- a
// position covered by another cell's span has no block of its own at all.
// `tableGrid` (Store-based) / `blockTableGrid` (plain-Block-tree-based, for
// serde/clipboard fragments) compute the full rows x cols matrix from that
// sparser shape, like the HTML table layout algorithm. Every op below that
// needs to know "what's really at row r, col c" goes through one of these
// instead of assuming childIds.length === column count -- true only for a
// table with no merged cells (still the common case, and exactly what the
// original childIds-based functions below were written/tested against).

export type { CellPos, TableOpResult } from "./table/shared.js";
export type { GridCell, GridPos } from "./table/grid.js";
export type { CellContent, TableGrid } from "./table/paste.js";
export { buildTableBlock, cellPosition } from "./table/position.js";
export { cellGridPosition, cellIdAt, tableGrid } from "./table/grid.js";
export {
  buildAddColumnOps,
  buildAddRowOps,
  buildDeleteColumnOps,
  buildDeleteRowOps,
  buildDeleteTableOps,
  buildToggleHeaderRowOps,
} from "./table/rows-cols.js";
export { buildMergeCellsOps, buildSplitCellOps, canMergeCells } from "./table/merge.js";
export { buildMoveColumnOps, buildMoveRowOps } from "./table/move.js";
export { buildTablePasteOps, rowHeightsOf, tableFragmentGrid } from "./table/paste.js";
export { buildCellBackgroundOps } from "./table/background.js";
export { COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN, buildColumnWidthOps, buildResetColumnWidthsOps, clampColumnWidth } from "./table/width.js";
export { columnWidths, singleColumnCells } from "../model/column-width.js"; // the reader, for the view and the resize handle
