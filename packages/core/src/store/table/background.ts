import { COLOR_PALETTE } from "../../model/builtins.js";
import type { Registry } from "../../model/schema.js";
import type { Op, Store } from "../types.js";
import { tableGrid } from "./grid.js";
import type { TableOpResult } from "./shared.js";

/** Sets the palette background (`backgroundColor`, same tokens as block
 * background) on every cell covered by the rectangle [r1..r2] x [c1..c2].
 * `"default"` or null clears it. A covered position has no block of its own,
 * so each distinct anchor gets one setProps op. Null for a token outside
 * COLOR_PALETTE (stored names only, never hex) or a rectangle outside the grid. */
export function buildCellBackgroundOps(store: Store, registry: Registry, tableId: string, r1: number, c1: number, r2: number, c2: number, color: string | null): TableOpResult | null {
  if (color !== null && !(COLOR_PALETTE as readonly string[]).includes(color)) return null;
  const rowMin = Math.min(r1, r2);
  const rowMax = Math.max(r1, r2);
  const colMin = Math.min(c1, c2);
  const colMax = Math.max(c1, c2);
  const grid = tableGrid(store, registry, tableId);
  if (rowMin < 0 || colMin < 0 || rowMax >= grid.length || colMax >= (grid[0]?.length ?? 0)) return null;
  const value = color === null || color === "default" ? undefined : color;
  const seen = new Set<string>();
  const ops: Op[] = [];
  for (let r = rowMin; r <= rowMax; r++) {
    for (let c = colMin; c <= colMax; c++) {
      const g = grid[r]?.[c];
      if (!g || seen.has(g.cellId)) continue;
      seen.add(g.cellId);
      ops.push({ type: "setProps", id: g.cellId, patch: { backgroundColor: value } });
    }
  }
  if (ops.length === 0) return null;
  return { ops, selection: { type: "cells", tableId, anchor: [rowMin, colMin], focus: [rowMax, colMax] } };
}
