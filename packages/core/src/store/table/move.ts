import type { Registry } from "../../model/schema.js";
import type { Op, Point, Selection, Store } from "../types.js";
import { colSpanCrossesRange, countAnchorsBefore, rowSpanCrossesRange, tableGrid } from "./grid.js";
import type { TableOpResult } from "./shared.js";

/** Reorders row `from` to land at index `to` (both plain row-block indices --
 * rows always map 1:1 to blocks, spans never add/remove row blocks). Rejects
 * (null, no-op) when any rowspan>1 cell's vertical extent intersects
 * [min(from,to), max(from,to)] -- moving would split that merge. */
export function buildMoveRowOps(store: Store, registry: Registry, tableId: string, from: number, to: number): TableOpResult | null {
  const table = store.records.get(tableId);
  if (!table) return null;
  const rowIds = table.childIds;
  if (from < 0 || from >= rowIds.length || to < 0 || to >= rowIds.length || from === to) return null;
  const grid = tableGrid(store, registry, tableId);
  if (rowSpanCrossesRange(grid, Math.min(from, to), Math.max(from, to))) return null;
  const rowId = rowIds[from]!;
  const ops: Op[] = [{ type: "moveBlock", id: rowId, newParentId: tableId, index: to }];
  const firstCellId = store.records.get(rowId)?.childIds[0] ?? null;
  const selection: Selection | null = firstCellId ? { type: "text", anchor: { blockId: firstCellId, offset: 0 }, focus: { blockId: firstCellId, offset: 0 } } : null;
  return { ops, selection };
}

/** Reorders grid column `from` to land at index `to`. Rejects (null, no-op)
 * when any colspan>1 cell's horizontal extent intersects [min(from,to),
 * max(from,to)] -- moving would split that merge. Emits one moveBlock per
 * row that actually anchors a cell at column `from` (a row where that
 * position is covered by a rowspan from above has nothing of its own to
 * move -- the row that owns it is handled on its own turn). */
export function buildMoveColumnOps(store: Store, registry: Registry, tableId: string, from: number, to: number): TableOpResult | null {
  const grid = tableGrid(store, registry, tableId);
  const width = grid[0]?.length ?? 0;
  if (width === 0 || from < 0 || from >= width || to < 0 || to >= width || from === to) return null;
  if (colSpanCrossesRange(grid, Math.min(from, to), Math.max(from, to))) return null;
  const table = store.records.get(tableId)!;
  const ops: Op[] = [];
  let caretCellId: string | null = null;
  for (let r = 0; r < grid.length; r++) {
    const fromCell = grid[r]?.[from];
    if (!fromCell || !fromCell.isAnchor) continue;
    const rowId = table.childIds[r]!;
    // `countAnchorsBefore` counts every OTHER anchor before grid column `to`
    // (fromCell itself, wherever it sits, never lands strictly before its
    // own position without also being excluded by the very next line's own
    // removal) -- this is exactly the position moveBlock (below) should
    // insert at within the row's post-removal ("without fromCell") childIds
    // array to land fromCell at grid column `to`.
    const toIdx = countAnchorsBefore(grid[r], to);
    ops.push({ type: "moveBlock", id: fromCell.cellId, newParentId: rowId, index: toIdx });
    if (caretCellId === null) caretCellId = fromCell.cellId;
  }
  if (!caretCellId) return null;
  const caret: Point = { blockId: caretCellId, offset: 0 };
  return { ops, selection: { type: "text", anchor: caret, focus: caret } };
}
