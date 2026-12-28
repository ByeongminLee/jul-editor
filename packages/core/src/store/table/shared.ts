import { getProp } from "../../model/canonical.js";
import { newId } from "../../model/id.js";
import type { Registry } from "../../model/schema.js";
import { clampSpan } from "../../model/table-grid.js";
import type { Block } from "../../model/types.js";
import type { BlockRecord, Op, Selection } from "../types.js";

export interface CellPos {
  tableId: string;
  rowId: string;
  /** 0-based row/col index of this cell within its table. */
  row: number;
  col: number;
  /** Total row count of the table, and this cell's OWN row's cell count. */
  rows: number;
  cols: number;
}

export function emptyCell(): Block {
  return { id: newId(), type: "tableCell", props: {}, content: [] };
}

export interface TableOpResult {
  ops: Op[];
  selection: Selection | null;
}

// ---- grid layout ------------------------------------------------------

export function cellSpan(cellRec: BlockRecord | undefined, key: "colspan" | "rowspan", registry: Registry): number {
  if (!cellRec) return 1;
  return clampSpan(getProp<number>({ id: cellRec.id, type: cellRec.type, props: cellRec.props }, key, registry));
}
