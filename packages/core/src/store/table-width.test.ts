// Column widths. Rule (shared reader in model/column-width.ts):
// a column's width is the `width` of the TOPMOST cell that spans only that
// column (colspan 1) and has one. Setting writes to that cell (or to the
// topmost single-column cell when none has a width) and clears any other
// width in the column. Structure ops that remove or widen the holder hand the
// value to the next single-column cell of that column in the same batch.
import { describe, expect, it } from "vitest";
import { para, r, storeFrom } from "./test-helpers.js";
import { applyOp } from "./ops.js";
import {
  buildAddColumnOps,
  buildAddRowOps,
  buildColumnWidthOps,
  buildDeleteColumnOps,
  buildDeleteRowOps,
  buildMergeCellsOps,
  buildMoveColumnOps,
  buildMoveRowOps,
  buildResetColumnWidthsOps,
  buildSplitCellOps,
  buildTablePasteOps,
  COLUMN_WIDTH_MAX,
  COLUMN_WIDTH_MIN,
  tableGrid,
} from "./";
import { columnWidths } from "../model/column-width.js";
import { createTransaction } from "./transaction.js";
import type { Op, Store } from "./types.js";
import type { Block, Inline } from "../model/types.js";

function commitAll(store: Store, ops: Op[]): Store {
  let s = store;
  for (const op of ops) s = applyOp(s, op, r).store;
  return s;
}

function cell(id: string, text = ""): Block {
  return { id, type: "tableCell", props: {}, content: text ? [{ type: "text", text }] : [] };
}

function table(rows: string[][]): Store {
  return storeFrom([
    {
      id: "t1",
      type: "table",
      props: {},
      children: rows.map((ids, i) => ({ id: `r${i + 1}`, type: "tableRow", props: {}, children: ids.map((id) => cell(id, id)) })),
    },
    para("after", "after"),
  ]);
}

/** 2 rows x 3 cols: a1 b1 c1 / a2 b2 c2. */
function threeCols(): Store {
  return table([
    ["a1", "b1", "c1"],
    ["a2", "b2", "c2"],
  ]);
}

/** 3 rows x 3 cols: a1 b1 c1 / a2 b2 c2 / a3 b3 c3. */
function threeRows(): Store {
  return table([
    ["a1", "b1", "c1"],
    ["a2", "b2", "c2"],
    ["a3", "b3", "c3"],
  ]);
}

/** Column widths read through the shared rule (null = automatic). */
function widths(store: Store): (number | null)[] {
  return columnWidths(tableGrid(store, r, "t1"));
}

function setWidth(store: Store, col: number, px: number): Store {
  const res = buildColumnWidthOps(store, r, "t1", col, px);
  if (!res) throw new Error(`no width op for col ${col}`);
  return commitAll(store, res.ops);
}

/** 3x3 with widths 100 / 200 / 300 on the top row. */
const base3 = () => setWidth(setWidth(setWidth(threeRows(), 0, 100), 1, 200), 2, 300);

describe("column width builders", () => {
  it("stores the width on the topmost single-column cell of that column", () => {
    const after = setWidth(threeCols(), 1, 200);
    expect(widths(after)).toEqual([null, 200, null]);
    expect(after.records.get("b1")?.props.width).toBe(200);
    expect(after.records.get("b2")?.props.width).toBeUndefined();
  });

  it("clamps to the minimum and maximum", () => {
    expect(COLUMN_WIDTH_MIN).toBe(48);
    expect(COLUMN_WIDTH_MAX).toBe(1200);
    expect(widths(setWidth(threeCols(), 0, 10))).toEqual([48, null, null]);
    expect(widths(setWidth(threeCols(), 0, 99999))).toEqual([1200, null, null]);
    expect(widths(setWidth(threeCols(), 0, 150.7))).toEqual([151, null, null]);
  });

  it("refuses a non-number, a column outside the grid, and a column with no single-column cell at all", () => {
    expect(buildColumnWidthOps(threeCols(), r, "t1", 0, Number.NaN)).toBeNull();
    expect(buildColumnWidthOps(threeCols(), r, "t1", 0, Infinity)).toBeNull();
    expect(buildColumnWidthOps(threeCols(), r, "t1", 9, 100)).toBeNull();
    const allMerged = commitAll(threeCols(), buildMergeCellsOps(threeCols(), r, "t1", 0, 0, 1, 2)!.ops);
    expect(buildColumnWidthOps(allMerged, r, "t1", 1, 100)).toBeNull();
  });

  it("setting clears any other width in that column in the same batch", () => {
    const stray = commitAll(threeRows(), [{ type: "setProps", id: "b3", patch: { width: 150 } }]);
    const set = setWidth(stray, 1, 200); // b3 already provides the width, so it keeps it
    expect(set.records.get("b3")?.props.width).toBe(200);
    expect(set.records.get("b1")?.props.width).toBeUndefined();
    expect(widths(set)).toEqual([null, 200, null]);
  });

  it("a column whose top row is merged gets its width on the topmost single-column cell below", () => {
    const title = commitAll(threeCols(), buildMergeCellsOps(threeCols(), r, "t1", 0, 0, 0, 2)!.ops);
    const after = setWidth(title, 1, 180);
    expect(after.records.get("b2")?.props.width).toBe(180);
    expect(widths(after)).toEqual([null, 180, null]);
  });

  it("reset clears every width in the table, under spans too, and is null when nothing is set", () => {
    const set = setWidth(setWidth(threeRows(), 0, 100), 2, 300);
    const res = buildResetColumnWidthsOps(set, r, "t1");
    expect(res).not.toBeNull();
    expect(widths(commitAll(set, res!.ops))).toEqual([null, null, null]);
    expect(buildResetColumnWidthsOps(threeRows(), r, "t1")).toBeNull();
  });

  it("a drag is one op batch per column", () => {
    const res = buildColumnWidthOps(threeCols(), r, "t1", 0, 120);
    expect(res!.ops).toHaveLength(1);
  });
});

describe("widths follow their columns through column edits", () => {
  const base = () => setWidth(setWidth(setWidth(threeCols(), 0, 100), 1, 200), 2, 300);

  it("insert keeps widths on their columns and leaves the new column automatic", () => {
    const res = buildAddColumnOps(base(), r, "b1", false)!; // insert after col 1
    expect(widths(commitAll(base(), res.ops))).toEqual([100, 200, null, 300]);
  });

  it("delete removes only that column's width", () => {
    const res = buildDeleteColumnOps(base(), r, "b1")!;
    expect(widths(commitAll(base(), res.ops))).toEqual([100, 300]);
  });

  it("move carries the widths with the moved column", () => {
    const res = buildMoveColumnOps(base(), r, "t1", 2, 0)!;
    expect(widths(commitAll(base(), res.ops))).toEqual([300, 100, 200]);
  });
});

describe("widths follow their columns through row edits", () => {
  it("moving row 0 down keeps every width", () => {
    const res = buildMoveRowOps(base3(), r, "t1", 0, 2)!;
    expect(widths(commitAll(base3(), res.ops))).toEqual([100, 200, 300]);
  });

  it("moving a row up to row 0 keeps every width", () => {
    const res = buildMoveRowOps(base3(), r, "t1", 2, 0)!;
    expect(widths(commitAll(base3(), res.ops))).toEqual([100, 200, 300]);
  });

  it("inserting a row above row 0 keeps every width", () => {
    const res = buildAddRowOps(base3(), r, "a1", true)!;
    expect(widths(commitAll(base3(), res.ops))).toEqual([100, 200, 300]);
  });

  it("deleting row 0 hands each width to the topmost remaining single-column cell", () => {
    const res = buildDeleteRowOps(base3(), r, "a1")!;
    const after = commitAll(base3(), res.ops);
    expect(widths(after)).toEqual([100, 200, 300]);
    expect(after.records.get("b2")?.props.width).toBe(200);
  });

  it("deleting a middle row keeps every width where it is", () => {
    const res = buildDeleteRowOps(base3(), r, "a2")!;
    expect(widths(commitAll(base3(), res.ops))).toEqual([100, 200, 300]);
  });
});

describe("merged title row", () => {
  const title = () => commitAll(base3(), buildMergeCellsOps(base3(), r, "t1", 0, 0, 0, 2)!.ops);

  it("merging the title row keeps every column width on the rows below", () => {
    expect(widths(title())).toEqual([100, 200, 300]);
  });

  it("a column under the merged title can be resized", () => {
    const after = setWidth(title(), 1, 250);
    expect(widths(after)).toEqual([100, 250, 300]);
  });

  it("reset clears the widths under the merged title", () => {
    const res = buildResetColumnWidthsOps(title(), r, "t1")!;
    expect(widths(commitAll(title(), res.ops))).toEqual([null, null, null]);
  });

  it("splitting the title row again keeps the widths", () => {
    const res = buildSplitCellOps(title(), r, "a1")!;
    expect(widths(commitAll(title(), res.ops))).toEqual([100, 200, 300]);
  });
});

describe("merge and paste over a width holder", () => {
  it("a range that holds a width keeps it on the next single-column cell of that column", () => {
    const res = buildMergeCellsOps(base3(), r, "t1", 0, 1, 1, 2)!; // 2x2 block, cols 1-2
    const after = commitAll(base3(), res.ops);
    expect(widths(after)).toEqual([100, 200, 300]);
    expect(after.records.get("b3")?.props.width).toBe(200);
  });

  it("a vertical merge keeps the width on the merged cell", () => {
    const res = buildMergeCellsOps(base3(), r, "t1", 0, 1, 1, 1)!; // b1 + b2
    expect(widths(commitAll(base3(), res.ops))).toEqual([100, 200, 300]);
  });

  it("pasting a span over width holders hands their widths to the cells that stay", () => {
    const text = (t: string): Inline[] => [{ type: "text", text: t }];
    // Row 0 pasted over a1 | b1 c1: X in col 0, a 2-column span Y over cols 1-2 (col 2 is null: covered).
    const grid = [
      [
        { content: text("X"), colspan: 1, rowspan: 1 },
        { content: text("Y"), colspan: 2, rowspan: 1 },
        null,
      ],
    ];
    const res = buildTablePasteOps(base3(), r, "t1", 0, 0, grid);
    const after = commitAll(base3(), res.ops);
    expect(widths(after)).toEqual([100, 200, 300]);
  });
});

describe("seeded convergence with mixed ops", () => {
  // mulberry32: small seeded PRNG so every run is the same sequence.
  function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it("500 seeds: width changes mixed with row/column insert, move, delete, merge and split; replicas end identical and read the same widths", () => {
    for (let seed = 1; seed <= 500; seed++) {
      const rand = rng(seed);
      const pick = (n: number) => Math.floor(rand() * n);
      let a = threeRows();
      const log: Op[] = [];
      for (let step = 0; step < 30; step++) {
        const grid = tableGrid(a, r, "t1");
        const rows = grid.length;
        const cols = grid[0]?.length ?? 0;
        if (rows === 0 || cols === 0) break;
        const col = pick(cols);
        const row = pick(rows);
        const cellId = grid[row]![col]!.cellId;
        const before = widths(a);
        const kind = pick(12);
        let res: { ops: Op[] } | null = null;
        let rowOp = false;
        if (kind <= 2) res = buildColumnWidthOps(a, r, "t1", col, 48 + pick(900));
        else if (kind === 3) res = buildAddColumnOps(a, r, cellId, rand() < 0.5);
        else if (kind === 4 && cols > 1) res = buildDeleteColumnOps(a, r, cellId);
        else if (kind === 5 && cols > 1) res = buildMoveColumnOps(a, r, "t1", col, pick(cols));
        else if (kind === 6) {
          res = buildAddRowOps(a, r, cellId, rand() < 0.5);
          rowOp = true;
        } else if (kind === 7 && rows > 1) {
          res = buildDeleteRowOps(a, r, cellId);
          rowOp = true;
        } else if (kind === 8 && rows > 1) {
          res = buildMoveRowOps(a, r, "t1", row, pick(rows));
          rowOp = true;
        } else if (kind === 9) {
          const r2 = pick(rows);
          const c2 = pick(cols);
          res = buildMergeCellsOps(a, r, "t1", row, col, r2, c2);
        } else if (kind === 10) {
          const spanned = grid.flat().find((g) => g?.isAnchor && (g.colspan > 1 || g.rowspan > 1));
          if (spanned) res = buildSplitCellOps(a, r, spanned.cellId);
        } else if (kind === 11 && rand() < 0.2) res = buildResetColumnWidthsOps(a, r, "t1");
        if (!res) continue;
        log.push(...res.ops);
        a = commitAll(a, res.ops);
        if (rowOp) {
          // A row edit never moves a column's width to another column: a column keeps its
          // width, unless it no longer has any single-column cell (then it reads automatic).
          const after = widths(a);
          const afterGrid = tableGrid(a, r, "t1");
          before.forEach((w, c) => {
            if (w === null || after[c] === w) return;
            const hasSingle = afterGrid.some((rowCells) => rowCells[c]?.colspan === 1);
            expect(after[c], `seed ${seed} step ${step} column ${c}`).toBeNull();
            expect(hasSingle, `seed ${seed} step ${step} column ${c} lost its width while it still has a single-column cell`).toBe(false);
          });
        }
      }
      // Replica B replays the same log: identical records, identical widths read.
      const b = commitAll(threeRows(), log);
      expect(JSON.stringify([...b.records.entries()]), `seed ${seed}`).toBe(JSON.stringify([...a.records.entries()]));
      expect(widths(b), `seed ${seed}`).toEqual(widths(a));
    }
  });

  it("two replicas applying the same ordered log end identical, and width ops commute with structure on other columns", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const rand = rng(seed * 7);
      const base = setWidth(setWidth(threeCols(), 0, 110), 2, 260);
      const w = buildColumnWidthOps(base, r, "t1", 0, 48 + Math.floor(rand() * 900))!;
      // structure change that does not touch column 0's top cell (add after col 2, or move col 1 to 2)
      const s = rand() < 0.5 ? buildAddColumnOps(base, r, "c1", false)! : buildMoveColumnOps(base, r, "t1", 1, 2)!;
      const wFirst = commitAll(commitAll(base, w.ops), s.ops);
      const sFirst = commitAll(commitAll(base, s.ops), w.ops);
      expect(JSON.stringify([...sFirst.records.entries()]), `seed ${seed}`).toBe(JSON.stringify([...wFirst.records.entries()]));
    }
  });

  it("same column changed by two people: one replay order gives one result on every replica", () => {
    const base = setWidth(threeCols(), 1, 200);
    const x = buildColumnWidthOps(base, r, "t1", 1, 300)!;
    const y = buildColumnWidthOps(base, r, "t1", 1, 400)!;
    const logOrder = commitAll(commitAll(base, x.ops), y.ops);
    const replica = commitAll(commitAll(base, x.ops), y.ops);
    expect(widths(replica)).toEqual(widths(logOrder));
    expect(widths(logOrder)).toEqual([null, 400, null]);
  });
});

describe("pasting a table keeps sizes", () => {
  const pasteAt = (store: Store, block: Block) => createTransaction({ store, selection: null }, r).pasteFragment({ type: "cells", tableId: "t1", anchor: [0, 0], focus: [0, 0] }, [block]).commit().state.store;
  const span2: Block = { ...cell("s", "s"), props: { colspan: 2 } };

  it("moves widths to a pasted row when the first row becomes one merged cell", () => {
    let store = table([["a", "b"]]);
    for (const [col, px] of [[0, 100], [1, 120]] as const) store = commitAll(store, buildColumnWidthOps(store, r, "t1", col, px)!.ops);
    const after = pasteAt(store, { id: "p", type: "table", props: {}, children: [
      { id: "p1", type: "tableRow", props: {}, children: [span2] },
      { id: "p2", type: "tableRow", props: { height: 84 }, children: [cell("x", "x"), cell("y", "y")] },
    ] });
    expect(columnWidths(tableGrid(after, r, "t1"))).toEqual([100, 120]);
    expect(after.records.get("t1")!.childIds.map((id) => after.records.get(id)!.props.height)).toEqual([undefined, 84]);
  });
});
