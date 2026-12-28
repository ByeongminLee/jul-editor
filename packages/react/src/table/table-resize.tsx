// Column resize for the current table: one separator per column on its right edge. Pointer drag shows a guide line and commits ONE width on release
// (one undo step). Keyboard: a focusable separator, Left/Right move 8px (Shift
// 32px), Escape cancels a drag. Nothing renders in read-only mode. Geometry is
// viewport-based (fixed), re-measured on scroll and resize, so the table's own
// scroll container moves the handles with it.
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import { useContext, useEffect, useReducer, useState } from "react";
import { COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN, cellGridPosition, columnWidths, singleColumnCells, tableGrid } from "@jul-editor/core";
import { LabelsContext, useEditorContext } from "../context.js";
import { useCommands, useEditor, useEditorState, useReadOnly } from "../hooks.js";
import { handleClick } from "../toolbar.js";
import { useTableState } from "./use-table-state.js";

interface Column {
  col: number;
  /** the single-column cell the handle is measured from (its right edge is the column's edge). */
  cellId: string;
  rect: DOMRect;
  width: number;
}

interface Drag {
  tableId: string;
  col: number;
  cellId: string;
  startX: number;
  startWidth: number;
  x: number;
}

/** Column edges of the table, measured now. A column with no single-column cell has no handle. */
function columnsOf(editor: NonNullable<ReturnType<typeof useEditor>>, registry: ReturnType<typeof useEditorContext>["registry"], tableId: string): Column[] {
  const state = editor.getState();
  const grid = tableGrid(state.store, registry, tableId);
  const widths = columnWidths(grid);
  const out: Column[] = [];
  widths.forEach((stored, col) => {
    const first = singleColumnCells(grid, col)[0];
    if (!first) return;
    const rect = editor.getBlockRect(first.cellId);
    // The stored width is the truth; a column without one starts from its measured box.
    if (rect) out.push({ col, cellId: first.cellId, rect, width: stored ?? Math.round(rect.width) });
  });
  return out;
}

function clampWidth(px: number): number {
  return Math.min(COLUMN_WIDTH_MAX, Math.max(COLUMN_WIDTH_MIN, Math.round(px)));
}

const HANDLE_WIDTH = 8;

// Shared with core (store/table.ts COLUMN_WIDTH_MIN/MAX) so keyboard, drag and the stored value agree.

export function TableColumnResizer() {
  const editor = useEditor();
  const ctx = useEditorContext("TableColumnResizer");
  const state = useTableState();
  const readOnly = useReadOnly();
  const labels = useContext(LabelsContext);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [drag, setDrag] = useState<Drag | null>(null);
  // Re-measure when the layout moves (scroll inside any container, window resize) or the table changes.
  const tableId = state.inTable ? state.tableId : null;
  // Subscribing re-renders this component when any column width (or the table) changes.
  useEditorState((s) => {
    if (!tableId) return "";
    return columnWidths(tableGrid(s.store, ctx.registry, tableId)).join(",");
  });
  useEffect(() => {
    const again = () => rerender();
    window.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("scroll", again, true);
      window.removeEventListener("resize", again);
    };
  }, []);

  useEffect(() => {
    if (readOnly || drag?.tableId !== tableId) setDrag(null);
  }, [readOnly, tableId, drag?.tableId]);

  if (!editor || readOnly || !tableId) return null;
  const table = editor.getBlockRect(tableId);
  if (!table) return null;
  const columns = columnsOf(editor, ctx.registry, tableId).filter((c) => c.rect.right >= table.left && c.rect.right <= table.right);

  const commit = (col: number, px: number) => {
    const w = clampWidth(px);
    editor.update((tx) => tx.setColumnWidth(tableId, col, w));
  };

  const onPointerDown = (c: Column) => (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault(); // keep the text selection where it is
    e.currentTarget.focus({ preventScroll: true }); // the handle takes focus, so arrow keys work right after a click
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ tableId, col: c.col, cellId: c.cellId, startX: e.clientX, startWidth: c.width, x: e.clientX });
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag) setDrag({ ...drag, x: e.clientX });
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const next = clampWidth(drag.startWidth + (e.clientX - drag.startX));
    setDrag(null);
    const pos = cellGridPosition(editor.getState().store, ctx.registry, drag.cellId);
    if (drag.tableId !== tableId || pos?.tableId !== tableId || pos.col !== drag.col || pos.colspan !== 1) return;
    if (next !== drag.startWidth) commit(drag.col, next);
    e.currentTarget.focus({ preventScroll: true });
  };
  const onKeyDown = (c: Column) => (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      setDrag(null);
      return;
    }
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = e.shiftKey ? 32 : 8;
    const next = clampWidth(c.width + (e.key === "ArrowRight" ? step : -step));
    if (next !== c.width) {
      commit(c.col, next);
      // The editor takes focus back on every commit; return it to the handle so the next key resizes again.
      e.currentTarget.focus({ preventScroll: true });
    }
  };

  const guide = drag && (
    <div className="jul-table-resize-guide" aria-hidden="true" style={{ left: drag.x, top: table.top, height: table.height } as CSSProperties} />
  );

  return (
    <div className="jul-table-resize-layer" style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 10 }}>
      {columns.map((c) => (
        <div
          key={c.col}
          role="separator"
          aria-orientation="vertical"
          aria-label={`${labels.tableResizeColumn} ${c.col + 1}`}
          aria-valuemin={COLUMN_WIDTH_MIN}
          aria-valuemax={COLUMN_WIDTH_MAX}
          aria-valuenow={drag && drag.col === c.col ? clampWidth(drag.startWidth + (drag.x - drag.startX)) : c.width}
          tabIndex={0}
          className="jul-table-resize-handle"
          style={{ position: "fixed", left: c.rect.right - HANDLE_WIDTH / 2, top: table.top, height: table.height, width: HANDLE_WIDTH, pointerEvents: "auto" }}
          onPointerDown={onPointerDown(c)}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setDrag(null)}
          onKeyDown={onKeyDown(c)}
        />
      ))}
      {guide}
    </div>
  );
}

/** Clears every column width of the current table. Hidden in read-only mode, disabled outside a table. */
export function ResetColumnWidths() {
  const { inTable } = useTableState();
  const readOnly = useReadOnly();
  const commands = useCommands();
  const editor = useEditor();
  const label = useContext(LabelsContext).tableResetColumnWidths;
  if (readOnly) return null;
  return (
    <button type="button" disabled={!inTable} aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={handleClick(editor, () => commands.resetColumnWidths())}>
      {label}
    </button>
  );
}
