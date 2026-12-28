import { getProp } from "../../model/canonical.js";
import { newId } from "../../model/id.js";
import type { Registry } from "../../model/schema.js";
import type { Block } from "../../model/types.js";
import { contentLength, siblingsOf } from "../store.js";
import type { Op, Point, Store } from "../types.js";
import { cellGridPosition, countAnchorsBefore, tableGrid } from "./grid.js";
import type { TableOpResult } from "./shared.js";
import { columnRange, handWidthsOver } from "./width.js";

// ---- add/delete row|column (grid-aware: a span crossing the edit boundary --------
// is extended/shrunk instead of torn) --------------------------------------------

export function buildAddRowOps(store: Store, registry: Registry, cellId: string, before: boolean): TableOpResult | null {
  const pos = cellGridPosition(store, registry, cellId);
  if (!pos) return null;
  const grid = tableGrid(store, registry, pos.tableId);
  const width = grid[0]?.length ?? pos.cols;
  const insertIdx = before ? pos.row : pos.row + pos.rowspan;
  const ops: Op[] = [];
  const cells: Block[] = [];
  let caretCellId: string | null = null;
  for (let c = 0; c < width; c++) {
    const above = insertIdx > 0 ? (grid[insertIdx - 1]?.[c] ?? null) : null;
    const below = insertIdx < grid.length ? (grid[insertIdx]?.[c] ?? null) : null;
    if (above && below && above.cellId === below.cellId) {
      // A rowspan crosses this boundary -- extend it by one row instead of
      // inserting a brand-new cell at this column (matches how spreadsheets/
      // other table editors insert a row through an existing vertical merge).
      ops.push({ type: "setProps", id: above.cellId, patch: { rowspan: above.rowspan + 1 } });
    } else {
      const id = newId();
      cells.push({ id, type: "tableCell", props: {}, content: [] });
      if (caretCellId === null) caretCellId = id;
    }
  }
  const newRow: Block = { id: newId(), type: "tableRow", props: {}, children: cells };
  ops.push({ type: "insertBlock", parentId: pos.tableId, index: insertIdx, block: newRow });
  const caret: Point = { blockId: caretCellId ?? cellId, offset: 0 };
  return { ops, selection: { type: "text", anchor: caret, focus: caret } };
}

export function buildAddColumnOps(store: Store, registry: Registry, cellId: string, before: boolean): TableOpResult | null {
  const pos = cellGridPosition(store, registry, cellId);
  if (!pos) return null;
  const grid = tableGrid(store, registry, pos.tableId);
  const insertIdx = before ? pos.col : pos.col + pos.colspan;
  const table = store.records.get(pos.tableId)!;
  const ops: Op[] = [];
  let caretCellId: string | null = null;
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const left = insertIdx > 0 ? (row[insertIdx - 1] ?? null) : null;
    const right = insertIdx < row.length ? (row[insertIdx] ?? null) : null;
    const rowId = table.childIds[r]!;
    if (left && right && left.cellId === right.cellId) {
      // A colspan crosses this boundary -- extend it instead of splitting it.
      ops.push({ type: "setProps", id: left.cellId, patch: { colspan: left.colspan + 1 } });
    } else {
      const id = newId();
      const index = countAnchorsBefore(row, insertIdx);
      ops.push({ type: "insertBlock", parentId: rowId, index, block: { id, type: "tableCell", props: {}, content: [] } });
      if (r === pos.row && caretCellId === null) caretCellId = id;
    }
  }
  const caret: Point = { blockId: caretCellId ?? cellId, offset: 0 };
  return { ops, selection: { type: "text", anchor: caret, focus: caret } };
}

export function buildDeleteRowOps(store: Store, registry: Registry, cellId: string): TableOpResult | null {
  const pos = cellGridPosition(store, registry, cellId);
  if (!pos) return null;
  if (pos.rows <= 1) return buildDeleteTableOps(store, registry, pos.tableId);
  const grid = tableGrid(store, registry, pos.tableId);
  const table = store.records.get(pos.tableId)!;
  const targetRow = pos.row;
  const rowId = table.childIds[targetRow]!;
  const width = grid[0]?.length ?? 0;
  const ops: Op[] = [];
  const handled = new Set<string>();
  // two-or-more rowspan cells relocating out of the SAME deleted row must
  // each land in the grid column order they actually had -- `countAnchorsBefore`
  // below is computed against the PRE-delete next-row grid, so it doesn't (and
  // can't) know about a cell THIS SAME LOOP already relocated into that row at
  // an earlier (smaller) column; `relocatedIntoNextRow` tracks that count and
  // adds it back in, since every earlier-column relocation always lands
  // before this one in the final childIds order.
  let relocatedIntoNextRow = 0;
  for (let c = 0; c < width; c++) {
    const g = grid[targetRow]?.[c];
    if (!g || handled.has(g.cellId)) continue;
    handled.add(g.cellId);
    const [ar] = g.anchor;
    if (ar !== targetRow) {
      // Covered by a rowspan anchored ABOVE this row -- just shrink it.
      const next = g.rowspan - 1;
      ops.push({ type: "setProps", id: g.cellId, patch: { rowspan: next > 1 ? next : undefined } });
    } else if (g.rowspan > 1) {
      // Anchored HERE with a rowspan reaching below -- relocate the cell
      // block (keeps its own content/id) down into the next row it still
      // covers, and shrink the span by the one row being removed.
      const nextRowId = table.childIds[targetRow + 1]!;
      const insertIdx = countAnchorsBefore(grid[targetRow + 1], c) + relocatedIntoNextRow;
      ops.push({ type: "moveBlock", id: g.cellId, newParentId: nextRowId, index: insertIdx });
      relocatedIntoNextRow++;
      const next = g.rowspan - 1;
      ops.push({ type: "setProps", id: g.cellId, patch: { rowspan: next > 1 ? next : undefined } });
    }
    // else: an ordinary (rowspan 1) cell anchored here -- removed along with
    // the row block itself below, nothing extra needed.
  }
  const gone = new Set<string>();
  for (const g of grid[targetRow] ?? []) if (g && g.anchor[0] === targetRow && g.rowspan === 1) gone.add(g.cellId);
  handWidthsOver(grid, columnRange(0, width - 1), gone, new Set(), ops);
  ops.push({ type: "removeBlock", id: rowId });
  const postRowIds = table.childIds.filter((id) => id !== rowId);
  const targetRowId = postRowIds[Math.min(pos.row, postRowIds.length - 1)]!;
  const targetRowRec = store.records.get(targetRowId)!;
  const col = Math.min(pos.col, targetRowRec.childIds.length - 1);
  const caret: Point = { blockId: targetRowRec.childIds[Math.max(0, col)]!, offset: 0 };
  return { ops, selection: { type: "text", anchor: caret, focus: caret } };
}

export function buildDeleteColumnOps(store: Store, registry: Registry, cellId: string): TableOpResult | null {
  const pos = cellGridPosition(store, registry, cellId);
  if (!pos) return null;
  if (pos.cols <= 1) return buildDeleteTableOps(store, registry, pos.tableId);
  const grid = tableGrid(store, registry, pos.tableId);
  const table = store.records.get(pos.tableId)!;
  const targetCol = pos.col;
  const ops: Op[] = [];
  for (let r = 0; r < table.childIds.length; r++) {
    const g = grid[r]?.[targetCol];
    if (!g) continue;
    if (g.anchor[1] !== targetCol) {
      // Covered by a colspan anchored to the LEFT in this same row -- shrink it.
      const next = g.colspan - 1;
      ops.push({ type: "setProps", id: g.cellId, patch: { colspan: next > 1 ? next : undefined } });
    } else if (g.colspan > 1) {
      // Anchored HERE with a colspan reaching right -- stays in place
      // (colspan is horizontal-only, so the block itself never needs to
      // move), just shrink it by the one column being removed.
      const next = g.colspan - 1;
      ops.push({ type: "setProps", id: g.cellId, patch: { colspan: next > 1 ? next : undefined } });
    } else {
      ops.push({ type: "removeBlock", id: g.cellId });
    }
  }
  const refRow = store.records.get(pos.rowId)!;
  const postCellIds = refRow.childIds.filter((id) => id !== cellId);
  const col = Math.min(pos.col, postCellIds.length - 1);
  if (postCellIds.length === 0) return { ops, selection: null };
  const caret: Point = { blockId: postCellIds[Math.max(0, col)]!, offset: 0 };
  return { ops, selection: { type: "text", anchor: caret, focus: caret } };
}

/** Removes the whole table, selecting the nearest surviving sibling (a text
 * caret when it has a content slot, else a block selection) -- same fallback
 * shape as interaction.ts's onDeleteBlockSelection. */
export function buildDeleteTableOps(store: Store, registry: Registry, tableId: string): TableOpResult {
  const { siblings, index } = siblingsOf(store, tableId);
  const ops: Op[] = [{ type: "removeBlock", id: tableId }];
  const afterId = siblings[index + 1] ?? null;
  const beforeId = index > 0 ? siblings[index - 1]! : null;
  const targetId = afterId ?? beforeId;
  if (!targetId) return { ops, selection: null };
  const targetRec = store.records.get(targetId);
  const spec = registry.blocks.get(targetRec?.type ?? "");
  if (spec?.content === "inline" || spec?.content === "code") {
    const offset = targetId === beforeId ? contentLength(targetRec?.content) : 0;
    const caret: Point = { blockId: targetId, offset };
    return { ops, selection: { type: "text", anchor: caret, focus: caret } };
  }
  return { ops, selection: { type: "block", ids: [targetId] } };
}

export function buildToggleHeaderRowOps(store: Store, registry: Registry, tableId: string): Op[] {
  const rec = store.records.get(tableId);
  if (!rec) return [];
  const current = getProp<boolean>({ id: rec.id, type: rec.type, props: rec.props }, "headerRow", registry) ?? true;
  return [{ type: "setProps", id: tableId, patch: { headerRow: !current } }];
}
