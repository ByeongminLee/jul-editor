import { newId } from "../id.js";
import type { Registry } from "../schema.js";
import type { Block } from "../types.js";
import { getProp } from "./json.js";

// a tableRow's childIds list only the cells that are their own
// ANCHOR (see the grid model in store/table.ts) -- padding
// by childIds COUNT (the old body here) is span-unaware and corrupts any
// merged table on every reload (phantom cells inserted at positions a span
// already covers). `blockTableGrid` below is the same HTML-table-layout
// algorithm as store/table.ts's `tableGrid`/`tableFragmentGrid`, reimplemented
// over a plain (already schema-normalized) Block tree -- this runs from
// normalizeDoc, store-free and DOM-free, before any Store exists (fromJSON/
// fromHTML/fromMarkdown/paste all funnel through here).
const MAX_SPAN = 100;

function clampSpanValue(n: number | undefined): number {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 1) return 1;
  return Math.min(Math.floor(n), MAX_SPAN);
}

interface BlockGridSlot {
  cell: Block;
  anchor: [number, number];
  isAnchor: boolean;
  colspan: number;
  rowspan: number;
}

/** Span-aware grid over a table's raw (already schema-normalized) rows.
 * a colspan is ALSO clamped to the table's own "natural" width (the
 * widest row's raw cell count) -- store/table.ts's tableGrid only clamps
 * rowspan against the row count (an independent, already-known quantity);
 * colspan has no such bound of its own, so a hostile colspan (e.g. 99999,
 * already capped to MAX_SPAN by clampSpanValue) would otherwise still blow
 * the grid out to MAX_SPAN columns. Two guards keep this from squeezing a
 * LEGITIMATE merge:
 *  - only engaged with 2+ rows -- a single-row table has no OTHER row to
 *    measure a "natural" width against (a table-serde test pins a single-row
 *    `colspan="99999"` cell clamping to exactly 100, not 1).
 *  - only applied to a row that itself has 2+ raw cells of its own -- a row
 *    consisting of just ONE (possibly wide) cell is exactly what a genuine
 *    colspan/rowspan merge looks like from the raw-childIds side (fewer,
 *    wider cells is the whole point of colspan), so its own raw count of 1
 *    is never treated as a width ceiling for itself (a copy/paste fragment of
 *    a merged 2x2 region -- one cell, colspan=2 rowspan=2 -- must round-trip
 *    unclamped; only a row that ALSO carries independent normal-width
 *    evidence, i.e. 2+ cells, ever constrains another row's span). */
function blockTableGrid(rows: Block[], registry: Registry): (BlockGridSlot | null)[][] {
  const naturalWidth = rows.length > 1 ? rows.reduce((m, r) => Math.max(m, (r.children ?? []).length), 0) : 0;
  const grid: (BlockGridSlot | null)[][] = rows.map(() => []);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r]!;
    const rowChildren = row.children ?? [];
    const clampColspan = naturalWidth > 0 && rowChildren.length >= 2;
    let col = 0;
    for (const cellBlock of rowChildren) {
      while (grid[r]![col]) col++;
      const rawColspan = clampSpanValue(getProp<number>(cellBlock, "colspan", registry));
      const colspan = clampColspan ? Math.max(1, Math.min(rawColspan, naturalWidth - col)) : rawColspan;
      const rowspan = Math.min(clampSpanValue(getProp<number>(cellBlock, "rowspan", registry)), rows.length - r);
      for (let rr = r; rr < r + rowspan; rr++) {
        (grid[rr] ??= []);
        for (let cc = col; cc < col + colspan; cc++) {
          grid[rr]![cc] = { cell: cellBlock, anchor: [r, col], isAnchor: rr === r && cc === col, colspan, rowspan };
        }
      }
      col += colspan;
    }
  }
  const width = grid.reduce((m, row) => Math.max(m, row.length), 0);
  for (const row of grid) for (let c = 0; c < width; c++) if (row[c] === undefined) row[c] = null;
  return grid;
}

export function padTableRows(rows: Block[], registry: Registry): Block[] {
  const grid = blockTableGrid(rows, registry);
  return rows.map((row, r) => {
    const gridRow = grid[r] ?? [];
    const padded: Block[] = [];
    for (const slot of gridRow) {
      if (slot === null) {
        padded.push({ id: newId(), type: "tableCell", props: {}, content: [] }); // genuine hole
        continue;
      }
      if (!slot.isAnchor) continue; // covered by another cell's span -- no block of its own
      const cell = slot.cell;
      const curColspan = getProp<number>(cell, "colspan", registry) ?? 1;
      const curRowspan = getProp<number>(cell, "rowspan", registry) ?? 1;
      if (curColspan === slot.colspan && curRowspan === slot.rowspan) {
        padded.push(cell);
        continue;
      }
      // A hostile/oversized span got clamped above -- write the clamped value
      // back so the stored prop matches the grid it was just placed into.
      const props = { ...cell.props };
      if (slot.colspan === 1) delete props.colspan;
      else props.colspan = slot.colspan;
      if (slot.rowspan === 1) delete props.rowspan;
      else props.rowspan = slot.rowspan;
      padded.push({ ...cell, props });
    }
    return { ...row, children: padded };
  });
}
