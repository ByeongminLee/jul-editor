// Table editor commands: insert a table, add/delete rows and columns, header toggle, merge/split cells,
// and moving a row or column. Each resolves its table/cell context from the current selection.

import { currentCellId, currentGridPos, currentTableId, insertPosition } from "./selection-queries.js";
import type { Editor, EditorCommandCtx } from "./types.js";

export function createTableCommands(ctx: EditorCommandCtx): Pick<Editor["commands"], "insertTable" | "addRowBefore" | "addRowAfter" | "addColumnBefore" | "addColumnAfter" | "deleteRow" | "deleteColumn" | "deleteTable" | "toggleHeaderRow" | "toggleRowNumbers" | "toggleStickyHeader" | "toggleStickyFirstColumn" | "setColumnWidth" | "resetColumnWidths" | "setCellBackground" | "mergeCells" | "splitCell" | "moveRowUp" | "moveRowDown" | "moveColumnLeft" | "moveColumnRight"> {
  const { registry, getView, commitAndSync } = ctx;
  const cur = () => getView().getState();
  /** Flips a boolean display prop on the current table (see store/table.ts). */
  function toggleTableFlag(key: "rowNumbers" | "stickyHeader" | "stickyFirstColumn"): void {
    const tableId = currentTableId(cur(), registry);
    const rec = tableId && cur().store.records.get(tableId);
    if (rec) commitAndSync((tx) => tx.setProps(tableId, { [key]: rec.props[key] !== true }));
  }
  return {
    insertTable(rows, cols, opts) {
      const { parentId, index } = insertPosition(cur());
      commitAndSync((tx) => tx.insertTable(parentId, index, rows, cols, opts));
    },
    addRowBefore() {
      const cellId = currentCellId(cur(), registry);
      if (cellId) commitAndSync((tx) => tx.addRowBefore(cellId));
    },
    addRowAfter() {
      const cellId = currentCellId(cur(), registry);
      if (cellId) commitAndSync((tx) => tx.addRowAfter(cellId));
    },
    addColumnBefore() {
      const cellId = currentCellId(cur(), registry);
      if (cellId) commitAndSync((tx) => tx.addColumnBefore(cellId));
    },
    addColumnAfter() {
      const cellId = currentCellId(cur(), registry);
      if (cellId) commitAndSync((tx) => tx.addColumnAfter(cellId));
    },
    deleteRow() {
      const cellId = currentCellId(cur(), registry);
      if (cellId) commitAndSync((tx) => tx.deleteRow(cellId));
    },
    deleteColumn() {
      const cellId = currentCellId(cur(), registry);
      if (cellId) commitAndSync((tx) => tx.deleteColumn(cellId));
    },
    deleteTable() {
      const tableId = currentTableId(cur(), registry);
      if (tableId) commitAndSync((tx) => tx.deleteTable(tableId));
    },
    toggleHeaderRow() {
      const tableId = currentTableId(cur(), registry);
      if (tableId) commitAndSync((tx) => tx.toggleHeaderRow(tableId));
    },
    toggleRowNumbers() {
      toggleTableFlag("rowNumbers");
    },
    toggleStickyHeader() {
      toggleTableFlag("stickyHeader");
    },
    toggleStickyFirstColumn() {
      toggleTableFlag("stickyFirstColumn");
    },
    setColumnWidth(col, px) {
      const tableId = currentTableId(cur(), registry);
      if (tableId) commitAndSync((tx) => tx.setColumnWidth(tableId, col, px));
    },
    resetColumnWidths() {
      const tableId = currentTableId(cur(), registry);
      if (tableId) commitAndSync((tx) => tx.resetColumnWidths(tableId));
    },
    setCellBackground(color) {
      const sel = cur().selection;
      const tableId = currentTableId(cur(), registry);
      if (!tableId) return;
      const pos = sel?.type === "cells" ? null : currentGridPos(cur(), registry);
      const rect = sel?.type === "cells"
        ? { r1: Math.min(sel.anchor[0], sel.focus[0]), c1: Math.min(sel.anchor[1], sel.focus[1]), r2: Math.max(sel.anchor[0], sel.focus[0]), c2: Math.max(sel.anchor[1], sel.focus[1]) }
        : pos ? { r1: pos.row, c1: pos.col, r2: pos.row + pos.rowspan - 1, c2: pos.col + pos.colspan - 1 } : null;
      if (!rect) return;
      commitAndSync((tx) => tx.setCellBackground(tableId, rect.r1, rect.c1, rect.r2, rect.c2, color));
    },
    mergeCells() {
      const sel = cur().selection;
      if (sel?.type !== "cells") return;
      const r1 = Math.min(sel.anchor[0], sel.focus[0]);
      const c1 = Math.min(sel.anchor[1], sel.focus[1]);
      const r2 = Math.max(sel.anchor[0], sel.focus[0]);
      const c2 = Math.max(sel.anchor[1], sel.focus[1]);
      commitAndSync((tx) => tx.mergeCells(sel.tableId, r1, c1, r2, c2));
    },
    splitCell() {
      const cellId = currentCellId(cur(), registry);
      if (cellId) commitAndSync((tx) => tx.splitCell(cellId));
    },
    moveRowUp() {
      const pos = currentGridPos(cur(), registry);
      if (pos && pos.row > 0) commitAndSync((tx) => tx.moveRow(pos.tableId, pos.row, pos.row - 1));
    },
    moveRowDown() {
      const pos = currentGridPos(cur(), registry);
      if (pos && pos.row + pos.rowspan < pos.rows) commitAndSync((tx) => tx.moveRow(pos.tableId, pos.row, pos.row + 1));
    },
    moveColumnLeft() {
      const pos = currentGridPos(cur(), registry);
      if (pos && pos.col > 0) commitAndSync((tx) => tx.moveColumn(pos.tableId, pos.col, pos.col - 1));
    },
    moveColumnRight() {
      const pos = currentGridPos(cur(), registry);
      if (pos && pos.col + pos.colspan < pos.cols) commitAndSync((tx) => tx.moveColumn(pos.tableId, pos.col, pos.col + 1));
    },
  };
}
