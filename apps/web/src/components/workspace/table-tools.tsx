import { COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN, rowHeightOf, singleColumnCells, tableGrid } from "@jul-editor/core";
import { Editor, TableColumnResizer, useEditor, useTableState } from "@jul-editor/react";
import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSiteSettings } from "../../app/site-settings.js";
import { useBubblePlacement } from "./bubble-placement.js";
import "../../styles/table-tools.css";

const MIN_HEIGHT = 32;
const ROW_HEIGHT = "--jul-row-height";
/** The element table.css lays out as the grid (the table itself is its scroll container). */
const gridOf = (table: HTMLElement) => table.querySelector<HTMLElement>(":scope > [data-jul-editor-children]")!;

function tracks(table: HTMLElement, axis: "width" | "height"): number[] {
  const grid = gridOf(table);
  const style = grid.ownerDocument.defaultView!.getComputedStyle(grid);
  const all = (axis === "width" ? style.gridTemplateColumns : style.gridTemplateRows).split(" ").map(Number.parseFloat);
  return axis === "width" && table.hasAttribute("data-jul-editor-row-numbers") ? all.slice(1) : all;
}

/** Table commands, the column resizer, and row resizing. */
export function TableTools() {
  const editor = useEditor();
  const table = useTableState();
  const { t } = useSiteSettings();
  const [rect, setRect] = useState<DOMRect | null>(null);
  const placement = useBubblePlacement(rect);

  useLayoutEffect(() => {
    if (!editor || !table.tableId) { setRect(null); return; }
    const root = editor.getRoot();
    const win = root.ownerDocument.defaultView!;
    let cell: HTMLElement | null = null;
    const update = () => setRect(cell?.getBoundingClientRect() ?? null);
    const findCell = () => {
      const { store, selection } = editor.getState();
      const id = selection?.type === "text" ? selection.anchor.blockId
        : selection?.type === "cells" ? tableGrid(store, editor.getRegistry(), selection.tableId)[selection.anchor[0]]?.[selection.anchor[1]]?.cellId
          : null;
      if (!id) cell = null;
      else if (cell?.dataset.id !== id || !root.contains(cell)) cell = root.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
      update();
    };
    findCell();
    win.addEventListener("scroll", update, true);
    win.addEventListener("resize", update);
    const unsubscribe = editor.on("change", findCell);
    return () => { unsubscribe(); win.removeEventListener("scroll", update, true); win.removeEventListener("resize", update); };
  }, [editor, table.tableId, table.row, table.col]);

  useEffect(() => {
    if (!editor) return;
    const root = editor.getRoot();
    const win = root.ownerDocument.defaultView!;
    let drag: { pointerId: number; rowId: string; rowEl: HTMLElement; start: number; height: number; value: number } | null = null;

    /** The row whose bottom edge is under the pointer. A merged cell ends at its last row. */
    function targetAt(event: PointerEvent): { el: HTMLElement; row: number } | null {
      if (editor!.isReadOnly()) return null;
      const cell = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-type="tableCell"]') : null;
      const el = cell?.closest<HTMLElement>('[data-type="table"]');
      if (!cell || !el || !root.contains(el) || Math.abs(event.clientY - cell.getBoundingClientRect().bottom) > 5) return null;
      const grid = tableGrid(editor!.getState().store, editor!.getRegistry(), el.dataset.id!);
      let row = grid.length - 1;
      while (row >= 0 && !grid[row]!.some((c) => c?.cellId === cell.dataset.id)) row--;
      return row < 0 ? null : { el, row };
    }
    function down(event: PointerEvent) {
      if (drag || event.button !== 0) return;
      const target = targetAt(event);
      const rowId = target && editor!.getState().store.records.get(target.el.dataset.id!)?.childIds[target.row];
      const rowEl = rowId && root.querySelector<HTMLElement>(`[data-id="${CSS.escape(rowId)}"]`);
      if (!target || !rowEl) return;
      event.preventDefault();
      event.stopPropagation();
      const height = tracks(target.el, "height")[target.row]!;
      drag = { pointerId: event.pointerId, rowId, rowEl, start: event.clientY, height, value: height };
    }
    function move(event: PointerEvent) {
      if (!drag) {
        root.style.cursor = targetAt(event) ? "row-resize" : "";
        return;
      }
      if (event.pointerId !== drag.pointerId) return;
      drag.value = Math.max(MIN_HEIGHT, Math.round(drag.height + event.clientY - drag.start));
      drag.rowEl.style.setProperty(ROW_HEIGHT, `${drag.value}px`); // shown only; the document changes on release
    }
    function up(event: PointerEvent) {
      if (!drag || event.pointerId !== drag.pointerId) return;
      if (event.type !== "pointercancel") move(event);
      const { rowId, rowEl, value, start } = drag;
      drag = null;
      root.style.cursor = "";
      // the row may be gone, or the editor read-only, by the time the pointer is released
      const saved = editor!.getState().store.records.get(rowId);
      const height = saved && rowHeightOf(saved.props);
      rowEl.style.setProperty(ROW_HEIGHT, height === undefined ? "" : `${height}px`);
      if (event.type === "pointercancel" || event.clientY === start || editor!.isReadOnly() || !saved) return;
      editor!.update((tx) => tx.setProps(rowId, { height: value }));
    }
    root.addEventListener("pointerdown", down, true);
    win.addEventListener("pointermove", move);
    win.addEventListener("pointerup", up);
    win.addEventListener("pointercancel", up);
    return () => {
      root.removeEventListener("pointerdown", down, true);
      win.removeEventListener("pointermove", move);
      win.removeEventListener("pointerup", up);
      win.removeEventListener("pointercancel", up);
      root.style.cursor = "";
    };
  }, [editor]);

  if (!table.inTable || !rect || !editor) return null;
  const tableId = table.tableId!;
  const selectedTable = editor.getRoot().querySelector<HTMLElement>(`[data-id="${CSS.escape(tableId)}"]`);
  if (!selectedTable) return null;
  const resize = (axis: "width" | "height", value: number) => editor.update((tx) => {
    if (axis === "width") return tx.setColumnWidth(tableId, table.col, value);
    const rowId = editor.getState().store.records.get(tableId)?.childIds[table.row];
    return rowId ? tx.setProps(rowId, { height: value }) : tx;
  });
  // a column whose cells are all merged with a neighbour has no cell to keep a width in
  const canSetWidth = singleColumnCells(tableGrid(editor.getState().store, editor.getRegistry(), tableId), table.col).length > 0;
  return <><TableColumnResizer />{createPortal(<div ref={placement.ref} style={placement.style} className="table-tools" role="group" aria-label={t("Table editing", "표 편집")} data-jul-editor-keep-selection="">
    <Editor.AddRowBefore /><Editor.AddRowAfter /><Editor.AddColumnBefore /><Editor.AddColumnAfter />
    <Editor.DeleteRow /><Editor.DeleteColumn /><Editor.ToggleHeaderRow /><Editor.MergeCells /><Editor.SplitCell />
    {(["width", "height"] as const).map((axis) => {
      const value = Math.round(tracks(selectedTable, axis)[axis === "width" ? table.col : table.row]!);
      if (!Number.isFinite(value)) return null;
      const min = axis === "width" ? COLUMN_WIDTH_MIN : MIN_HEIGHT;
      const label = axis === "width" ? t("Column width", "열 너비") : t("Row height", "행 높이");
      return <label key={`${axis}-${tableId}-${table.row}-${table.col}-${value}`}>{label} <input type="number" aria-label={label} disabled={axis === "width" && !canSetWidth} min={min} max={axis === "width" ? COLUMN_WIDTH_MAX : undefined} defaultValue={value}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }}
        onBlur={(event) => {
          const next = Math.round(event.currentTarget.valueAsNumber);
          if (next >= min && next !== value) resize(axis, next);
          else event.currentTarget.value = String(value);
        }} /></label>;
    })}
    <span>{t("Drag cell borders to resize", "셀 테두리를 드래그해 크기 조절")}</span>
  </div>, editor.getRoot().ownerDocument.body)}</>;
}
