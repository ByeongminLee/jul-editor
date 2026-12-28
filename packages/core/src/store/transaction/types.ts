// Public transaction types (TransactionResult, MoveBlockTarget, Transaction builder interface).
// Split out of store/transaction.ts; re-exported from there so importers are unchanged.
import type { Block, Json, Mark } from "../../model/types.js";
import type { EditorState, Op, Point, Selection } from "../types.js";

export interface TransactionResult {
  state: EditorState;
  changedIds: Set<string>;
  inverseOps: Op[];
}

/** where a block lands relative to `targetId` -- as a
 * sibling right before/after it, or nested as its last child. */
export type MoveBlockPlacement = "before" | "after" | "child";
export interface MoveBlockTarget {
  targetId: string;
  placement: MoveBlockPlacement;
}

export interface Transaction {
  insertBlock(parentId: string | null, index: number, block: Block): Transaction;
  removeBlock(id: string): Transaction;
  moveBlock(id: string, newParentId: string | null, index: number): Transaction;
  /** reparents/reorders `id` to sit before/after `target`'s
   * block or nested as its last child, resolved against THIS transaction's
   * own running store (so a caller batching several moves into one
   * transaction sees each move's siblings/indices already shifted by the
   * previous one). A silent no-op when the move is invalid -- dropping onto
   * itself, into its own descendant, or into a container its schema doesn't
   * admit (e.g. nesting under a codeBlock). */
  moveBlockTo(id: string, target: MoveBlockTarget): Transaction;
  setProps(id: string, patch: Record<string, Json | undefined>): Transaction;
  setType(id: string, blockType: string, props?: Record<string, Json>): Transaction;
  /** Wholesale swap of `id`'s own block (type/props/content/children), same
   * id/parent/position -- see store/types.ts's Op "replaceBlock" doc comment.
   * Unlike `setType`, never rejects for "would drop existing content" (a
   * caller reaches for this specifically to do that, e.g. converting a
   * non-empty paragraph straight into a void embed as one undo-safe step). */
  replaceBlock(id: string, block: Block): Transaction;
  replaceContent(id: string, from: number, to: number, inlines: NonNullable<Block["content"]>): Transaction;
  /** Adds (`add: true`) or removes one mark on [from, to) of block `id`
   * without touching its text. Unlike `toggleMark` the direction is explicit
   * and no Selection is needed, so a server or a plugin can call it. Like every
   * other method here, one `editor.update` is one undo step. */
  setMark(id: string, from: number, to: number, mark: Mark, add: boolean): Transaction;
  insertText(point: Point, text: string, marks?: Mark[]): Transaction;
  deleteRange(selection: Selection): Transaction;
  /** Splits the block at `point` (see edits.ts's buildSplitBlockOps).
   * `opts.type` gives the block created after the caret a different type
   * (Enter at the end of a heading starts a paragraph). */
  splitBlock(point: Point, opts?: { type?: string; select?: boolean }): Transaction;
  mergeBackward(blockId: string): Transaction;
  indent(id: string): Transaction;
  outdent(id: string): Transaction;
  toggleMark(selection: Selection, markType: string, attrs?: Record<string, Json>): Transaction;
  setBlockType(ids: string[], blockType: string, props?: Record<string, Json>): Transaction;
  /** Paste/drop insertion: replaces `selection` with `fragment` (a
   * decoded clipboard/drop fragment's top-level blocks, each with its own
   * fresh id already assigned by the caller). A non-collapsed `selection` is
   * deleted first, then the fragment is inserted at the resulting point --
   * see store/edits.ts's buildInsertFragmentOps for the actual merge rules.
   * Also sets the resulting caret itself (an exception to every other method
   * here leaving selection to the caller): only this method knows the
   * synthesized tail block's id the caret needs to land in. */
  pasteFragment(selection: Selection, fragment: Block[]): Transaction;
  /** inserts a fresh rows x cols table at (parentId, index), caret in
   * its first cell. */
  insertTable(parentId: string | null, index: number, rows: number, cols: number, opts?: { headerRow?: boolean }): Transaction;
  /** Every method below resolves its own table/row/column context from
   * `cellId` (any cell in the row/column/table to act on) -- a no-op when
   * `cellId` doesn't resolve to a real tableCell. */
  addRowBefore(cellId: string): Transaction;
  addRowAfter(cellId: string): Transaction;
  addColumnBefore(cellId: string): Transaction;
  addColumnAfter(cellId: string): Transaction;
  /** Deletes the row/column containing `cellId`; deletes the whole table
   * instead when it's the last remaining row/column. */
  deleteRow(cellId: string): Transaction;
  deleteColumn(cellId: string): Transaction;
  deleteTable(tableId: string): Transaction;
  toggleHeaderRow(tableId: string): Transaction;
  /** merges the grid rectangle [r1..r2] x [c1..c2] of `tableId` into
   * one cell (content concatenated as separate lines); a no-op when the
   * rectangle is non-rectangular (a covered cell only partially inside it) or
   * already a single cell -- see store/table.ts's buildMergeCellsOps. */
  mergeCells(tableId: string, r1: number, c1: number, r2: number, c2: number): Transaction;
  /** sets (or clears with "default") the palette background of every cell in the rectangle; see store/table.ts buildCellBackgroundOps. */
  setCellBackground(tableId: string, r1: number, c1: number, r2: number, c2: number, color: string | null): Transaction;
  /** sets column `col` width in px (clamped); see store/table.ts buildColumnWidthOps. */
  setColumnWidth(tableId: string, col: number, px: number): Transaction;
  /** clears every column width of the table. */
  resetColumnWidths(tableId: string): Transaction;
  /** splits a merged `cellId` back into its own 1x1 cells (the anchor
   * keeps its content, the rest start empty); a no-op when it isn't merged. */
  splitCell(cellId: string): Transaction;
  /** reorders row/grid-column `from` to land at index `to`; a no-op
   * when it would tear a rowspan/colspan crossing the moved range. */
  moveRow(tableId: string, from: number, to: number): Transaction;
  moveColumn(tableId: string, from: number, to: number): Transaction;
  setSelection(selection: Selection | null, opts?: { preserveOnRepair?: boolean }): Transaction;
  commit(): TransactionResult;
}
