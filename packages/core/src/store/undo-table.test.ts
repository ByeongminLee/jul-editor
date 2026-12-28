// Undo in a table: A changes its structure, B types and formats in cells that
// both still have, A undoes everything. The result must be what B's edits alone
// give. undo-oracle.test.ts does the same for paragraphs.
// Size: UNDO_ROUNDS sessions (default 200) from seed UNDO_FIRST_SEED (default 1).
import { describe, expect, it } from "vitest";
import type { Block } from "../model/types.js";
import { createHistory } from "./history.js";
import { applyOp } from "./ops.js";
import { toDoc } from "./store.js";
import {
  buildAddColumnOps,
  buildAddRowOps,
  buildCellBackgroundOps,
  buildDeleteColumnOps,
  buildDeleteRowOps,
  buildMergeCellsOps,
  buildMoveColumnOps,
  buildMoveRowOps,
  buildSplitCellOps,
  tableGrid,
} from "./table.js";
import { r, storeFrom } from "./test-helpers.js";
import type { EditorState, Op, Store } from "./types.js";

const ROUNDS = Number(process.env.UNDO_ROUNDS ?? 200);
const FIRST_SEED = Number(process.env.UNDO_FIRST_SEED ?? 1);
const ROWS = 4;
const COLS = 3;

function session(seed: number): void {
  let s = seed;
  const rnd = (n: number): number => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return (s >>> 8) % n;
  };
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)]!;
  const cell = (row: number, col: number): Block => ({ id: `c${row}${col}`, type: "tableCell", props: {}, content: [{ type: "text", text: `${row}${col}` }] });
  const table: Block = {
    id: "t",
    type: "table",
    props: {},
    children: Array.from({ length: ROWS }, (_, row) => ({ id: `r${row}`, type: "tableRow", props: {}, children: Array.from({ length: COLS }, (_, col) => cell(row, col)) })),
  };
  const start = storeFrom([table, { id: "p", type: "paragraph", props: {}, content: [] }]);
  const original = [...start.records.values()].filter((x) => x.type === "tableCell").map((x) => x.id);
  let solo = start;
  let state: EditorState = { store: start, selection: null };
  const history = createHistory();
  const log: string[] = [];

  function local(name: string, ops: readonly Op[] | undefined): void {
    if (!ops?.length) return;
    const before = state;
    let store: Store = before.store;
    const inverse: Op[] = [];
    const changed = new Set<string>();
    for (const op of ops) {
      const res = applyOp(store, op, r);
      store = res.store;
      inverse.unshift(res.inverse);
      for (const id of res.changedIds) changed.add(id);
    }
    if (changed.size === 0) return;
    log.push(`A ${name}`);
    state = { store, selection: null };
    history.push({ before, after: state, changedIds: changed, inverseOps: inverse });
  }
  function editA(): void {
    const st = state.store;
    const grid = tableGrid(st, r, "t");
    const cells = [...st.records.values()].filter((x) => x.type === "tableCell").map((x) => x.id);
    if (cells.length === 0) return;
    const id = pick(cells);
    const h = grid.length;
    const w = grid[0]?.length ?? 0;
    const r1 = rnd(h);
    const c1 = rnd(w);
    const r2 = Math.min(h - 1, r1 + rnd(2));
    const c2 = Math.min(w - 1, c1 + rnd(2));
    const kind = rnd(9);
    if (kind === 0) local(`add row ${id}`, buildAddRowOps(st, r, id, rnd(2) === 0)?.ops);
    else if (kind === 1) local(`add column ${id}`, buildAddColumnOps(st, r, id, rnd(2) === 0)?.ops);
    else if (kind === 2 && h > 1) local(`delete row ${id}`, buildDeleteRowOps(st, r, id)?.ops);
    else if (kind === 3 && w > 1) local(`delete column ${id}`, buildDeleteColumnOps(st, r, id)?.ops);
    else if (kind === 4) local(`merge ${r1},${c1},${r2},${c2}`, buildMergeCellsOps(st, r, "t", r1, c1, r2, c2)?.ops);
    else if (kind === 5) local(`split ${id}`, buildSplitCellOps(st, r, id)?.ops);
    else if (kind === 6) local(`move row ${r1} ${r2}`, buildMoveRowOps(st, r, "t", r1, r2)?.ops);
    else if (kind === 7) local(`move column ${c1} ${c2}`, buildMoveColumnOps(st, r, "t", c1, c2)?.ops);
    else local(`colour ${id}`, buildCellBackgroundOps(st, r, "t", r1, c1, r2, c2, "red")?.ops);
  }
  function editB(): void {
    const id = pick(original);
    if (!state.store.records.has(id)) return;
    const op: Op =
      rnd(3) > 0
        ? { type: "replaceContent", id, from: 0, to: 0, inlines: [{ type: "text", text: String.fromCharCode(0x4e00 + rnd(5000)) }] }
        : { type: "setProps", id, patch: { textAlign: pick(["center", "right"]) } };
    solo = applyOp(solo, op, r).store;
    const before = state.store;
    const after = applyOp(before, op, r).store;
    state = { store: after, selection: null };
    history.rebase([{ op, before, after }]);
    log.push(`B ${JSON.stringify(op)}`);
  }

  for (let i = 4 + rnd(8); i > 0; i--) {
    if (rnd(2) === 0) editA();
    else editB();
  }
  const screen = JSON.stringify(toDoc(state.store));
  let undone = 0;
  for (let res = history.undo(state.store); res; res = history.undo(state.store)) {
    state = res.state;
    undone++;
  }
  expect(JSON.stringify(toDoc(state.store)), `seed ${seed}\n${log.join("\n")}`).toBe(JSON.stringify(toDoc(solo)));
  for (; undone > 0; undone--) state = history.redo(state.store)!.state;
  expect(JSON.stringify(toDoc(state.store)), `redo, seed ${seed}\n${log.join("\n")}`).toBe(screen);
}

describe("undo in a table with a collaborator", () => {
  it("leaves exactly the collaborator's edits, and redo gives the screen back", () => {
    for (let seed = FIRST_SEED; seed < FIRST_SEED + ROUNDS; seed++) session(seed);
  }, 600_000);
});
