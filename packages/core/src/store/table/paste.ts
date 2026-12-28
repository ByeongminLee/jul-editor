import { getProp } from "../../model/canonical.js";
import { newId } from "../../model/id.js";
import type { Registry } from "../../model/schema.js";
import { clampSpan } from "../../model/table-grid.js";
import type { Block, Inline, Json } from "../../model/types.js";
import { contentLength } from "../store.js";
import type { Op, Store } from "../types.js";
import { tableGrid } from "./grid.js";
import type { TableOpResult } from "./shared.js";
import { columnRange, handWidthsOver } from "./width.js";

// ---- table-shaped paste (grows rows/cols as needed) -------------------------
// Table paste uses logical grid positions and preserves merges outside the pasted rectangle.

export interface CellContent {
  content: Inline[];
  colspan: number;
  rowspan: number;
}
/** A table's rows x cols grid: `grid[row][col]` is that cell's own content +
 * span, or null at a position covered by an earlier cell's span (skip it --
 * it's already represented at its anchor). */
export type TableGrid = (CellContent | null)[][];

/** A decoded table Block's own rows x cols grid (see module doc comment's
 * `blockTableGrid` -- same algorithm as `tableGrid`, over a plain Block tree
 * instead of a normalized Store, since a clipboard/paste fragment is a bare
 * Block, not yet in any store). */
export function tableFragmentGrid(registry: Registry, tableBlock: Block): TableGrid {
  const rows = tableBlock.children ?? [];
  const grid: (CellContent | null)[][] = rows.map(() => []);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    let col = 0;
    for (const cell of row.children ?? []) {
      while (grid[r]![col] !== undefined) col++;
      const colspan = clampSpan(getProp<number>(cell, "colspan", registry));
      const rowspan = Math.min(clampSpan(getProp<number>(cell, "rowspan", registry)), rows.length - r);
      for (let rr = r; rr < r + rowspan; rr++) {
        (grid[rr] ??= []);
        for (let cc = col; cc < col + colspan; cc++) {
          // Only the anchor position gets the real content -- a covered
          // position is represented by null (nothing to paste there on its
          // own; the anchor's own colspan/rowspan below re-creates the span).
          grid[rr]![cc] = rr === r && cc === col ? { content: cell.content ?? [], colspan, rowspan } : null;
        }
      }
      col += colspan;
    }
  }
  return grid;
}

/** The `height` prop of each row of a decoded table Block. */
export function rowHeightsOf(tableBlock: Block): (Json | undefined)[] {
  return (tableBlock.children ?? []).map((row) => row.props.height);
}

/** `rowHeights` (one per source row) go to the rows this paste adds; a row already there keeps its own height. */
export function buildTablePasteOps(store: Store, registry: Registry, tableId: string, anchorRow: number, anchorCol: number, grid: TableGrid, rowHeights: readonly (Json | undefined)[] = []): TableOpResult {
  const srcRows = grid.length;
  const srcCols = grid.reduce((m, r) => Math.max(m, r.length), 0);
  const table = store.records.get(tableId);
  if (srcRows === 0 || srcCols === 0 || !table) return { ops: [], selection: null };

  const destination = tableGrid(store, registry, tableId);
  const currentCols = destination[0]?.length ?? 0;
  const finalCols = Math.max(currentCols, anchorCol + srcCols);
  const finalRows = Math.max(destination.length, anchorRow + srcRows);

  function contentFor(r: number, c: number): CellContent | null | undefined {
    if (r < anchorRow || r >= anchorRow + srcRows) return undefined;
    if (c < anchorCol || c >= anchorCol + srcCols) return undefined;
    return grid[r - anchorRow]?.[c - anchorCol] ?? null;
  }

  const split = new Set<string>();
  for (let r = anchorRow; r < anchorRow + srcRows; r++) {
    for (let c = anchorCol; c < anchorCol + srcCols; c++) {
      const cell = destination[r]?.[c];
      if (cell && (cell.colspan > 1 || cell.rowspan > 1)) split.add(cell.cellId);
    }
  }

  const ops: Op[] = [];
  const gone = new Set<string>();
  const spanned = new Set<string>();
  // topmost cell of each column that spans only that column because of this paste: a width can move there
  const single = new Map<number, (width: number) => void>();
  for (let r = 0; r < finalRows; r++) {
    const rowId = table.childIds[r];
    const newCells: Block[] = [];
    let index = 0;
    for (let c = 0; c < finalCols; c++) {
      const target = destination[r]?.[c];
      if (target && !target.isAnchor && !split.has(target.cellId)) continue;
      const id = target?.isAnchor ? target.cellId : undefined;
      const source = contentFor(r, c);
      if (source === null) {
        if (id) {
          ops.push({ type: "removeBlock", id });
          gone.add(id);
        }
        continue;
      }
      if (id) {
        if (source) {
          const to = contentLength(store.records.get(id)?.content);
          ops.push({ type: "replaceContent", id, from: 0, to, inlines: source.content });
        }
        if (source || split.has(id)) {
          const colspan = source && source.colspan > 1 ? source.colspan : undefined;
          const rowspan = source && source.rowspan > 1 ? source.rowspan : undefined;
          const patch: Record<string, Json | undefined> = { colspan, rowspan };
          if (colspan) {
            patch.width = undefined; // a span no longer carries a column width
            spanned.add(id);
          }
          ops.push({ type: "setProps", id, patch });
          if (split.has(id) && !colspan && !single.has(c)) single.set(c, (width) => { patch.width = width; });
        }
        index++;
        continue;
      }
      const props: Record<string, Json> = {};
      if (source && source.colspan > 1) props.colspan = source.colspan;
      if (source && source.rowspan > 1) props.rowspan = source.rowspan;
      const block: Block = { id: newId(), type: "tableCell", props, content: source?.content ?? [] };
      if (props.colspan === undefined && !single.has(c)) single.set(c, (width) => { props.width = width; });
      if (rowId) ops.push({ type: "insertBlock", parentId: rowId, index, block });
      else newCells.push(block);
      index++;
    }
    if (!rowId) {
      const height = rowHeights[r - anchorRow];
      ops.push({ type: "insertBlock", parentId: tableId, index: r, block: { id: newId(), type: "tableRow", props: height === undefined ? {} : { height }, children: newCells } });
    }
  }

  for (const [col, width] of handWidthsOver(destination, columnRange(anchorCol, anchorCol + srcCols - 1), gone, spanned, ops)) single.get(col)?.(width);

  const anchor: [number, number] = [anchorRow, anchorCol];
  const focus: [number, number] = [anchorRow + srcRows - 1, anchorCol + srcCols - 1];
  return { ops, selection: { type: "cells", tableId, anchor, focus } };
}
