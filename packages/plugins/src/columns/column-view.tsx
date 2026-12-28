"use client";

// Column renderer (decorated block, so the editor mounts it beside the column's content).
// Editing mode: renders a vertical separator on the column's left edge (not on the first column), which
//   - drags to move width between this column and its left neighbour (live preview, one store write on release),
//   - takes ArrowLeft/ArrowRight (1% with Shift, 5% otherwise), Home/End (collapse toward the minimum),
//     and Enter (reset every column to an equal share),
//   - resets to equal widths on double-click.
//   The column's own width is written as a flex weight by an effect, so a changed sibling re-lays out too.
// Read-only mode (`readOnly`): no separator, no store access; it lays out the stored width and returns the
//   children, if the host passed any (an editor and EditorView render the body themselves). Every write goes through `editor.update`, so the read-only
//   guard in the store blocks them in one place. Components that must check readOnly: this file's
//   separator (returns no handle when readOnly), the chip popover (chips-view.tsx) and the child-pages and
//   page-include controls (their readOnly/updateProps guards), plus decision-view.tsx's toggle.
import { useEffect, useReducer, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import type { Editor } from "@jul-editor/core";
import { readOnlyOf } from "../view-props.js";
import type { PluginViewProps } from "../view-props.js";
import { columnWidthOf, setColumnWidths } from "./block.js";
import { effectiveWidths, MIN_COLUMN_WIDTH, resizeAt, round1 } from "./widths.js";

export interface ColumnViewProps extends PluginViewProps {
  children?: ReactNode;
  className?: string;
}

/** Flex rule for one column in a host's own layout: a stored width is a fixed share, an unset one fills the rest. */
export function columnFlex(width: number | undefined): string {
  return width === undefined ? "1 1 0" : `0 0 ${width}%`;
}

const WEIGHT = "--jul-column-weight";

function siblingsOf(editor: Editor, blockId: string): { parentId: string; ids: string[]; index: number; widths: number[] } | null {
  const store = editor.getState().store;
  const rec = store.records.get(blockId);
  if (!rec?.parentId) return null;
  const ids = store.records.get(rec.parentId)?.childIds ?? [];
  const index = ids.indexOf(blockId);
  const stored = ids.map((id) => columnWidthOf(store.records.get(id)?.props ?? {}));
  return { parentId: rec.parentId, ids, index, widths: effectiveWidths(stored) };
}

export function ColumnView({ block, editor, readOnly: readOnlyProp, children, className, locale }: ColumnViewProps): ReactNode {
  const readOnly = readOnlyOf(editor, readOnlyProp);
  const ref = useRef<HTMLSpanElement>(null);
  const width = columnWidthOf(block.props);
  const ko = locale === "ko";
  // Siblings' widths live in other blocks, so re-render on every editor change to keep the values fresh.
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => (editor && !readOnly ? editor.on("change", bump) : undefined), [editor, readOnly]);

  // Both modes: the column's flex share goes on its own wrapper (the flex item), found from the hidden or
  // visible anchor below. A plain inner div could not change the layout, so the wrapper is the one that moves.
  useEffect(() => {
    const wrapper = ref.current?.closest<HTMLElement>('[data-type="column"]');
    const row = wrapper?.parentElement;
    if (!wrapper || !row) return;
    wrapper.dataset.julColumnWidth = String(width ?? "");
    const syncWeights = () => {
      const columns = Array.from(row.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.type === "column");
      const stored = columns.map((el) => Number(el.dataset.julColumnWidth) || undefined);
      const weights = columns.length > 1 ? effectiveWidths(stored) : stored;
      columns.forEach((el, i) => el.style.setProperty(WEIGHT, String(weights[i] ?? 1)));
    };
    syncWeights();
    return () => {
      if (wrapper.parentElement !== row) syncWeights();
    };
  }, [readOnly, width]);

  if (readOnly) {
    return (
      <>
        <span ref={ref} hidden />
        {children !== undefined && <div data-jul-column-body="" className={className}>{children}</div>}
      </>
    );
  }

  const commit = (next: number[]) => {
    if (!editor) return;
    const info = siblingsOf(editor, block.id);
    if (info) setColumnWidths(editor, info.parentId, next);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (!editor || e.button !== 0) return;
    const info = siblingsOf(editor, block.id);
    if (!info || info.index <= 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const right = handle.closest<HTMLElement>('[data-type="column"]');
    const left = right?.previousElementSibling;
    const row = right?.parentElement;
    if (!row || !right || !(left instanceof HTMLElement)) return;
    const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
    const containerWidth = row.getBoundingClientRect().width - gap * (info.ids.length - 1);
    if (containerWidth <= 0) return;
    handle.setPointerCapture(e.pointerId);
    const leftWeight = left.style.getPropertyValue(WEIGHT);
    const rightWeight = right.style.getPropertyValue(WEIGHT);
    const start = e.clientX;
    const base = info.widths;
    let last = base;
    const preview = (next: number[]) => {
      last = next;
      left.style.setProperty(WEIGHT, String(next[info.index - 1]));
      right.style.setProperty(WEIGHT, String(next[info.index]));
    };
    const onMove = (ev: globalThis.PointerEvent) => preview(resizeAt(base, info.index, ((ev.clientX - start) / containerWidth) * 100));
    const onUp = (ev: globalThis.PointerEvent) => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      if (ev.type === "pointercancel") {
        left.style.setProperty(WEIGHT, leftWeight);
        right.style.setProperty(WEIGHT, rightWeight);
      } else if (last !== base) commit(last);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLSpanElement>) => {
    if (!editor) return;
    const info = siblingsOf(editor, block.id);
    if (!info || info.index <= 0) return;
    const step = e.shiftKey ? 1 : 5;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      commit(resizeAt(info.widths, info.index, e.key === "ArrowRight" ? step : -step));
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const leftW = info.widths[info.index - 1]!;
      const rightW = info.widths[info.index]!;
      commit(resizeAt(info.widths, info.index, e.key === "Home" ? MIN_COLUMN_WIDTH - leftW : rightW - MIN_COLUMN_WIDTH));
    } else if (e.key === "Enter") {
      e.preventDefault();
      setColumnWidths(editor, info.parentId, info.ids.map(() => undefined));
    }
  };

  const reset = () => {
    if (!editor) return;
    const info = siblingsOf(editor, block.id);
    if (info) setColumnWidths(editor, info.parentId, info.ids.map(() => undefined));
  };

  const info = editor ? siblingsOf(editor, block.id) : null;
  const isFirst = !info || info.index <= 0;
  if (isFirst) return <span ref={ref} data-jul-column-chrome="" hidden />;
  const leftW = info ? round1(info.widths[info.index - 1]!) : 0;
  const rightW = info ? round1(info.widths[info.index]!) : 0;

  return (
    <span
      ref={ref}
      data-jul-column-handle=""
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={ko ? "열 너비 조절" : "Resize columns"}
      aria-valuemin={MIN_COLUMN_WIDTH}
      aria-valuemax={round1(leftW + rightW - MIN_COLUMN_WIDTH)}
      aria-valuenow={leftW}
      aria-valuetext={ko ? `왼쪽 ${leftW}%, 오른쪽 ${rightW}%` : `Left ${leftW}%, right ${rightW}%`}
      className={className}
      onPointerDown={onPointerDown}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
      onMouseDown={(e) => e.preventDefault()}
    />
  );
}
