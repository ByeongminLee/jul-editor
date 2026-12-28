import { newId } from "../../model/id.js";
import type { Registry } from "../../model/schema.js";
import type { Inline, Json } from "../../model/types.js";
import { contentLength } from "../store.js";
import type { Op, Point, Selection, Store } from "../types.js";
import { cellGridPosition, countAnchorsBefore, tableGrid } from "./grid.js";
import { cellSpan } from "./shared.js";
import type { TableOpResult } from "./shared.js";
import { columnRange, handWidthsOver } from "./width.js";

// ---- merge / split cells ---------------------------------------------

function mergeRectangle(store: Store, registry: Registry, tableId: string, r1: number, c1: number, r2: number, c2: number) {
  const rowMin = Math.min(r1, r2);
  const rowMax = Math.max(r1, r2);
  const colMin = Math.min(c1, c2);
  const colMax = Math.max(c1, c2);
  const grid = tableGrid(store, registry, tableId);
  if (rowMin < 0 || colMin < 0 || rowMax >= grid.length || colMax >= (grid[0]?.length ?? 0)) return null;

  const seen = new Set<string>();
  const cellIds: string[] = [];
  for (let r = rowMin; r <= rowMax; r++) {
    for (let c = colMin; c <= colMax; c++) {
      const g = grid[r]?.[c];
      if (!g) return null; // hole -- an invalid/unrepaired grid, refuse rather than guess
      const [ar, ac] = g.anchor;
      if (ar < rowMin || ac < colMin || ar + g.rowspan - 1 > rowMax || ac + g.colspan - 1 > colMax) return null; // partial overlap
      if (!seen.has(g.cellId)) {
        seen.add(g.cellId);
        cellIds.push(g.cellId);
      }
    }
  }
  if (cellIds.length < 2) return null; // nothing to merge

  return { grid, cellIds, rowMin, rowMax, colMin, colMax };
}

/** Whether the selection contains at least two whole cells in one rectangle. */
export function canMergeCells(store: Store, registry: Registry, selection: Selection): boolean {
  return selection.type === "cells" && mergeRectangle(store, registry, selection.tableId, ...selection.anchor, ...selection.focus) !== null;
}

/** Merges the rectangle [r1..r2] x [c1..c2] (inclusive, grid coordinates) of
 * `tableId` into one cell. Rejects (null) a non-rectangular selection: every
 * cell touched by the rectangle must be FULLY contained within it (no cell
 * partially inside/outside), and a single already-merged cell exactly
 * filling the rectangle (nothing left to merge) is also rejected. Content is
 * concatenated as separate lines (a literal '\n' inline between each
 * surviving cell's own content, in reading order); the top-left cell keeps
 * its id (and so its content lands first). One TableOpResult -> one dispatch
 * -> one history entry. */
export function buildMergeCellsOps(store: Store, registry: Registry, tableId: string, r1: number, c1: number, r2: number, c2: number): TableOpResult | null {
  const rect = mergeRectangle(store, registry, tableId, r1, c1, r2, c2);
  if (!rect) return null;
  const { grid, cellIds, rowMin, rowMax, colMin, colMax } = rect;
  const anchorCellId = cellIds[0]!; // top-left-most, by reading order above
  let combined: Inline[] = store.records.get(anchorCellId)?.content ?? [];
  for (let i = 1; i < cellIds.length; i++) {
    const otherContent = store.records.get(cellIds[i]!)?.content ?? [];
    if (otherContent.length > 0) combined = [...combined, { type: "text", text: "\n" }, ...otherContent];
  }
  const ops: Op[] = [];
  const existingLen = contentLength(store.records.get(anchorCellId)?.content);
  ops.push({ type: "replaceContent", id: anchorCellId, from: 0, to: existingLen, inlines: combined });
  for (let i = 1; i < cellIds.length; i++) ops.push({ type: "removeBlock", id: cellIds[i]! });
  // Widths in the merged columns move to the cells that stay single-column; a cell that
  // spans more than one column no longer carries a width.
  handWidthsOver(grid, columnRange(colMin, colMax), new Set(cellIds.slice(1)), new Set(colMax > colMin ? [anchorCellId] : []), ops);
  const patch: Record<string, Json | undefined> = { colspan: colMax - colMin + 1, rowspan: rowMax - rowMin + 1 };
  if (colMax > colMin) patch.width = undefined;
  ops.push({ type: "setProps", id: anchorCellId, patch });
  const caret: Point = { blockId: anchorCellId, offset: 0 };
  return { ops, selection: { type: "text", anchor: caret, focus: caret } };
}

/** Splits a merged `cellId` back into its own 1x1 cells (all with empty
 * content) covering the rectangle it used to span -- the anchor keeps its id
 * AND its content; every other position gets a fresh empty tableCell. A
 * no-op (null) for a cell that isn't actually merged (colspan===rowspan===1). */
export function buildSplitCellOps(store: Store, registry: Registry, cellId: string): TableOpResult | null {
  const rec = store.records.get(cellId);
  if (!rec || rec.type !== "tableCell") return null;
  const colspan = cellSpan(rec, "colspan", registry);
  const rowspan = cellSpan(rec, "rowspan", registry);
  if (colspan <= 1 && rowspan <= 1) return null;
  const pos = cellGridPosition(store, registry, cellId);
  if (!pos) return null;
  const grid = tableGrid(store, registry, pos.tableId);
  const table = store.records.get(pos.tableId)!;
  const ops: Op[] = [{ type: "setProps", id: cellId, patch: { colspan: undefined, rowspan: undefined } }];
  for (let r = pos.row; r < pos.row + rowspan; r++) {
    const rowId = table.childIds[r];
    if (!rowId) continue;
    let insertIdx = countAnchorsBefore(grid[r], pos.col);
    for (let c = pos.col; c < pos.col + colspan; c++) {
      if (r === pos.row && c === pos.col) {
        insertIdx++; // the anchor's own (unchanged) slot
        continue;
      }
      ops.push({ type: "insertBlock", parentId: rowId, index: insertIdx, block: { id: newId(), type: "tableCell", props: {}, content: [] } });
      insertIdx++;
    }
  }
  const caret: Point = { blockId: cellId, offset: 0 };
  return { ops, selection: { type: "text", anchor: caret, focus: caret } };
}
