import { newId } from "../../model/id.js";
import type { Block, Json } from "../../model/types.js";
import { siblingsOf } from "../store.js";
import type { Store } from "../types.js";
import { emptyCell } from "./shared.js";
import type { CellPos } from "./shared.js";

/** `cellId`'s position within its table, or null when `cellId` isn't itself a
 * tableRow's child (i.e. not really a tableCell) -- structural, not a type
 * check, since only a real tableCell can ever be a tableRow's child (schema
 * admits nothing else there). Before merge/split support: `col`/`cols` are raw childIds
 * indices/counts, NOT grid columns -- exactly right for a table with no
 * merged cells (childIds index === grid column then), and left exactly as
 * tested/used everywhere before merge/split support for backward compatibility. Use
 * `cellGridPosition` when spans may be present. */
export function cellPosition(store: Store, cellId: string): CellPos | null {
  const { parentId: rowId, index: col } = siblingsOf(store, cellId);
  if (rowId === null || col < 0) return null;
  const row = store.records.get(rowId);
  if (!row) return null;
  const { parentId: tableId, index: rowIndex, siblings: rows } = siblingsOf(store, rowId);
  if (tableId === null || rowIndex < 0) return null;
  return { tableId, rowId, row: rowIndex, col, rows: rows.length, cols: row.childIds.length };
}


/** Builds a fresh rows x cols table Block tree (own ids, every cell empty).
 * `opts.headerRow === false` is the only prop ever set explicitly (the
 * schema default is already `true`, so the common case stores no props at
 * all, matching every other builder in this codebase that hands a fresh
 * Block straight to an insertBlock op without running it through
 * normalizeProps first). */
export function buildTableBlock(rows: number, cols: number, opts?: { headerRow?: boolean }): Block {
  const r = Math.max(1, rows);
  const c = Math.max(1, cols);
  const props: Record<string, Json> = {};
  if (opts?.headerRow === false) props.headerRow = false;
  const makeRow = (): Block => ({ id: newId(), type: "tableRow", props: {}, children: Array.from({ length: c }, emptyCell) });
  return { id: newId(), type: "table", props, children: Array.from({ length: r }, makeRow) };
}
