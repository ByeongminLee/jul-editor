// Undo checked against an independent answer: A edits, B edits in between, A
// undoes everything. B's edits are also applied to a document A never touched
// (`solo`), and the two must be equal. Replicas agreeing with each other would
// not show a wrong undo, because the damage is replicated too.
//
// Every character is unique, so the test translates B's edits between the two
// documents by looking characters up, without using rebase.ts. An edit is only
// made where both documents agree on its surroundings; overlapping edits have
// rules of their own (history-rebase.test.ts).
//
// Size: UNDO_ROUNDS sessions (default 300) from seed UNDO_FIRST_SEED (default 1).
import { describe, expect, it } from "vitest";
import type { Block, TextInline } from "../model/types.js";
import { createHistory } from "./history.js";
import type { PushOptions } from "./history.js";
import { applyOp } from "./ops.js";
import { toDoc } from "./store.js";
import { r, storeFrom } from "./test-helpers.js";
import { createTransaction } from "./transaction.js";
import type { Transaction } from "./transaction.js";
import type { EditorState, Op, Store } from "./types.js";

const ROUNDS = Number(process.env.UNDO_ROUNDS ?? 300);
const FIRST_SEED = Number(process.env.UNDO_FIRST_SEED ?? 1);

const bold = { type: "bold" }; // only B
const italic = { type: "italic" }; // only A

function session(seed: number): void {
  let s = seed;
  const rnd = (n: number): number => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return (s >>> 8) % n;
  };
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)]!;
  let nextChar = 0x4e00;
  const chars = (n: number): string => Array.from({ length: n }, () => String.fromCharCode(nextChar++)).join("");
  const block = (id: string, text: string): Block => ({ id, type: "paragraph", props: {}, content: text ? [{ type: "text", text }] : [] });
  const textOf = (st: Store, id: string): string => (st.records.get(id)?.content ?? []).map((i) => (i as TextInline).text).join("");
  const json = (st: Store): string => JSON.stringify(toDoc(st));

  const start = storeFrom(["a", "b", "c", "d"].map((id) => block(id, chars(4 + rnd(8)))));
  let solo = start;
  let state: EditorState = { store: start, selection: null };
  const history = createHistory();
  const log: string[] = [];
  // Where a block belongs is only a fact while its neighbours stay, so one
  // session has one kind of rearranging: A removes blocks, A moves them, or B does both.
  const aRestructures = pick([null, null, "remove", "move"] as const);
  // A mark over text A took out is known only by the characters around the gap,
  // so B leaves those alone afterwards (rule: put-back text follows its neighbours).
  const spanned = new Set<string>();
  const overSpan = (range: string): boolean => [...range].some((c) => spanned.has(c));
  const splitByA = new Set<string>(); // the blocks whose text A cut in two
  const movedByA = new Set<string>();
  const movedByB = new Set<string>();
  let n = 0;

  // -- A --
  function local(build: (tx: Transaction) => Transaction, name: string, opts?: PushOptions): void {
    const before = state;
    const result = build(createTransaction(before, r)).commit();
    log.push(`A ${name}`);
    if (result.changedIds.size === 0) return;
    state = result.state;
    history.push({ before, after: state, changedIds: result.changedIds, inverseOps: result.inverseOps }, opts);
  }
  let caret: { id: string; offset: number } | null = null;
  function editA(): void {
    const ids = state.store.rootIds;
    const id = pick(ids);
    const text = textOf(state.store, id);
    const from = rnd(text.length + 1);
    const to = Math.min(text.length, from + 1 + rnd(4));
    const kind = rnd(100);
    if (kind < 25) {
      // a burst: keystrokes that merge into one step, with B in between
      caret = { id, offset: from };
      for (let i = 1 + rnd(4); i > 0; i--) {
        const c = chars(1);
        // typing goes on after the character typed last, wherever B moved it
        local((tx) => tx.insertText({ blockId: caret!.id, offset: caret!.offset }, c), `type ${id}@${caret.offset}`, { blockId: id, mergeable: true });
        if (rnd(3) === 0) editB();
        const at = textOf(state.store, id).indexOf(c);
        if (at < 0) break;
        caret = { id, offset: at + 1 };
      }
    } else if (kind < 40) local((tx) => tx.replaceContent(id, from, to, []), `delete ${id}[${from},${to})`);
    else if (kind < 48) local((tx) => tx.replaceContent(id, from, to, [{ type: "text", text: chars(1 + rnd(3)) }]), `replace ${id}[${from},${to})`);
    else if (kind < 60) {
      for (const x of solo.rootIds) if (x === id || [...textOf(solo, x)].some((c) => text.includes(c))) splitByA.add(x);
      local((tx) => tx.splitBlock({ blockId: id, offset: from }), `split ${id}@${from}`);
    } else if (kind < 70) {
      if (aRestructures !== "move") local((tx) => tx.mergeBackward(id), `merge ${id}`); // a merge removes a block
    } else if (kind < 78) local((tx) => tx.setMark(id, from, to, italic, rnd(3) > 0), `mark ${id}[${from},${to})`);
    else if (kind < 83) local((tx) => tx.setType(id, "heading", { level: 1 + rnd(3) }), `heading ${id}`);
    else if (kind < 87) local((tx) => tx.setProps(id, { textAlign: pick(["center", "right"]) }), `align ${id}`);
    else if (kind < 92) {
      // one step that touches two blocks
      const other = pick(ids);
      local((tx) => tx.replaceContent(id, from, to, []).insertText({ blockId: other, offset: 0 }, chars(2)), `two ${id} ${other}`);
    } else if (!aRestructures) local((tx) => tx.insertBlock(null, rnd(ids.length + 1), block(`A${n++}`, chars(3))), "insert");
    else if (aRestructures === "move" && !movedByA.has(id)) {
      movedByA.add(id); // once: a second move forgets who came to stand next to it
      local((tx) => tx.moveBlock(id, null, rnd(ids.length)), `move ${id}`);
    } else if (ids.length > 1) local((tx) => tx.removeBlock(id), `remove ${id}`);
  }

  // -- B: the same edit on both documents, or nothing --
  function remote(soloOp: Op, op: Op): void {
    solo = applyOp(solo, soloOp, r).store;
    const before = state.store;
    const after = applyOp(before, op, r).store;
    state = { ...state, store: after };
    history.rebase([{ op, before, after }]);
    log.push(`B ${JSON.stringify(soloOp)} as ${JSON.stringify(op)}`);
  }
  function find(c: string): { id: string; at: number } | null {
    for (const id of state.store.records.keys()) {
      const at = textOf(state.store, id).indexOf(c);
      if (at >= 0) return { id, at };
    }
    return null;
  }
  function editB(): void {
    const id = pick(solo.rootIds);
    const text = textOf(solo, id);
    const from = rnd(text.length + 1);
    const to = Math.min(text.length, from + 1 + rnd(5));
    const kind = rnd(100);
    if (kind < 35) {
      // between two characters that are neighbours on screen too, or at an edge that is an edge there too
      const left = from > 0 ? find(text[from - 1]!) : null;
      const right = from < text.length ? find(text[from]!) : null;
      if ((from > 0 && !left) || (from < text.length && !right)) return;
      const text2 = left && textOf(state.store, left.id);
      const leftEnds = !left || left.at === text2!.length - 1;
      const rightStarts = !right || right.at === 0;
      const adjacent = left && right && left.id === right.id && right.at === left.at + 1;
      if (!adjacent && !(leftEnds && rightStarts)) return;
      // at the end of a merged block, one half of which was emptied, either half could be meant
      if ((!left || !right) && offScreen()) return;
      if (!left && !right && (!state.store.records.has(id) || textOf(state.store, id))) return;
      const spot = left ? { id: left.id, at: left.at + 1 } : right ? { id: right.id, at: 0 } : { id, at: 0 };
      const inlines: TextInline[] = [{ type: "text", text: chars(1 + rnd(3)) }];
      remote({ type: "replaceContent", id, from, to: from, inlines }, { type: "replaceContent", id: spot.id, from: spot.at, to: spot.at, inlines });
    } else if (kind < 55) {
      if (from === to || overSpan(text.slice(from, to))) return;
      const spot = find(text[from]!);
      if (!spot || textOf(state.store, spot.id).slice(spot.at, spot.at + to - from) !== text.slice(from, to)) return;
      remote({ type: "replaceContent", id, from, to, inlines: [] }, { type: "replaceContent", id: spot.id, from: spot.at, to: spot.at + to - from, inlines: [] });
    } else if (kind < 75) {
      // a mark may span text A put in or took out
      if (from === to || overSpan(text.slice(from, to))) return;
      const first = find(text[from]!);
      const last = find(text[to - 1]!);
      if (!first || !last || first.id !== last.id) return;
      // an end beside text A took out: on screen the mark would touch what follows the gap
      if ((from > 0 && !find(text[from - 1]!)) || (to < text.length && !find(text[to]!))) return;
      const add = rnd(4) > 0;
      if (textOf(state.store, first.id).slice(first.at, last.at + 1) !== text.slice(from, to)) {
        // and it must change the whole range, or the gap's neighbours tell nothing;
        // with a split at the gap, the text put back has a neighbour on one side only
        if (splitByA.has(id)) return;
        const plain = (st: Store, x: string, i: number, j: number): boolean =>
          st.records.get(x)!.content!.flatMap((n) => [...(n as TextInline).text].map(() => n as TextInline)).slice(i, j).every((n) => (n.marks ?? []).some((m) => m.type === "bold") !== add);
        if (!plain(solo, id, from, to) || !plain(state.store, first.id, first.at, last.at + 1)) return;
        for (const c of text.slice(from, to)) spanned.add(c);
      }
      remote({ type: "setMark", id, from, to, mark: bold, add }, { type: "setMark", id: first.id, from: first.at, to: last.at + 1, mark: bold, add });
    } else if (kind < 83) {
      if (!state.store.records.has(id)) return;
      const op: Op = { type: "setProps", id, patch: { backgroundColor: pick(["red", "blue"]) } };
      remote(op, op);
    } else if (kind < 92 || aRestructures !== null) {
      // between two blocks that are neighbours on screen too; after two moves by A
      // the steps between here and there have other neighbours, so not then
      if (movedByA.size > 1) return;
      const i = rnd(solo.rootIds.length + 1);
      const at = gap(solo.rootIds[i - 1], solo.rootIds[i], state.store.rootIds);
      if (at === null) return;
      const b = block(`B${n++}`, chars(3));
      remote({ type: "insertBlock", parentId: null, index: i, block: b }, { type: "insertBlock", parentId: null, index: at, block: b });
    } else if (kind < 96) {
      if (!state.store.records.has(id)) return;
      const rest = solo.rootIds.filter((x) => x !== id);
      const i = rnd(rest.length + 1);
      const at = gap(rest[i - 1], rest[i], state.store.rootIds.filter((x) => x !== id));
      if (at === null) return;
      // a block A took away finds its place by the ones that did not move, so leave it some
      if (offScreen() && movedByB.size > 0) return;
      movedByB.add(id);
      remote({ type: "moveBlock", id, newParentId: null, index: i }, { type: "moveBlock", id, newParentId: null, index: at });
    } else {
      // only a block whose text is all still in it, and nobody else's
      if (solo.rootIds.length < 3 || state.store.rootIds.length < 3 || !state.store.records.has(id)) return;
      // the other half of A's split outlives the block it came from (it may hold text)
      // and a merged block takes both halves along
      if (offScreen() || splitByA.has(id) || state.store.rootIds.some((x) => !solo.records.has(x))) return;
      const known = new Set(solo.rootIds.map((x) => textOf(solo, x)).join(""));
      if ([...textOf(state.store, id)].filter((c) => known.has(c)).join("") !== text) return;
      remote({ type: "removeBlock", id }, { type: "removeBlock", id });
    }
  }
  const offScreen = (): boolean => solo.rootIds.some((x) => !state.store.records.has(x));
  function gap(prev: string | undefined, next: string | undefined, list: readonly string[]): number | null {
    const at = prev === undefined ? 0 : list.indexOf(prev) + 1;
    if (prev !== undefined && at === 0) return null;
    return list[at] === next ? at : null;
  }

  const undoAll = (): number => {
    let steps = 0;
    for (let e = history.undo(state.store); e; e = history.undo(state.store), steps++) {
      state = e.state;
      if (e.changedIds.size === 0) log.push("(empty step)");
    }
    return steps;
  };
  const redoAll = (): void => {
    for (let e = history.redo(state.store); e; e = history.redo(state.store)) state = e.state;
  };
  const check = (got: string, want: string, what: string): void => expect(got, `seed ${seed}: ${what}\n${log.join("\n")}`).toBe(want);

  for (let i = 0; i < 12; i++) {
    if (rnd(2)) editA();
    else editB();
  }
  const edited = json(state.store);
  const steps = undoAll();
  check(json(state.store), json(solo), "undoing everything leaves B's edits alone");
  redoAll();
  check(json(state.store), edited, "redoing everything");
  // part of the way, more from B, then all the way back again
  for (let i = rnd(steps + 1); i > 0; i--) state = history.undo(state.store)!.state;
  for (let i = 0; i < 4; i++) editB();
  if (rnd(2)) redoAll();
  for (let i = 0; i < 3; i++) editB();
  undoAll();
  check(json(state.store), json(solo), "undoing again after more of B's edits");
}

/** Anything goes: both edit the same text and blocks, undos and redos come at
 * any moment. There is no single right document then, but who typed and who
 * deleted each character is known. */
function overlapping(seed: number): void {
  let s = seed;
  const rnd = (n: number): number => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return (s >>> 8) % n;
  };
  const pick = <T>(list: readonly T[]): T => list[rnd(list.length)]!;
  let nextChar = 0x4e00;
  const chars = (n: number): string => Array.from({ length: n }, () => String.fromCharCode(nextChar++)).join("");
  const inline = (text: string): TextInline[] => [{ type: "text", text }];
  const textOf = (id: string): string => (state.store.records.get(id)?.content ?? []).map((i) => (i as TextInline).text).join("");
  const all = (): string => [...state.store.records.keys()].map(textOf).join("");

  let state: EditorState = { store: storeFrom(["a", "b", "c", "d"].map((id) => ({ id, type: "paragraph", props: {}, content: inline(chars(6)) }))), selection: null };
  const history = createHistory();
  const byB = new Set(all()); // whoever typed it, not A
  const byA = new Set<string>();
  const deletedByB = new Set<string>();
  const removes = rnd(3) === 0; // B removes blocks: what they held (or A put there) goes with them
  const log: string[] = [];
  let n = 0;

  function check(): void {
    const where = `seed ${seed}\n${log.join("\n")}`;
    const { records, rootIds } = state.store;
    const seen: string[] = [];
    const walk = (ids: readonly string[], parentId: string | null): void => {
      for (const id of ids) {
        expect(records.get(id)?.parentId, where).toBe(parentId);
        seen.push(id);
        walk(records.get(id)!.childIds, id);
      }
    };
    walk(rootIds, null);
    expect(seen.length, `a block is listed twice or not at all, ${where}`).toBe(records.size);
    const text = all();
    expect(new Set(text).size, `a character is there twice, ${where}`).toBe(text.length);
  }

  for (let i = 0; i < 25; i++) {
    const ids = [...state.store.records.keys()];
    const id = pick(ids);
    const text = textOf(id);
    const from = rnd(text.length + 1);
    const to = Math.min(text.length, from + rnd(6));
    const kind = rnd(100);
    if (rnd(5) === 0) {
      const e = rnd(3) ? history.undo(state.store) : history.redo(state.store);
      if (e) state = e.state;
      log.push("A undo or redo");
    } else if (rnd(2)) {
      const before = state;
      const tx = createTransaction(before, r);
      const typed = chars(1 + rnd(3));
      for (const c of typed) byA.add(c);
      if (kind < 30) tx.insertText({ blockId: id, offset: from }, typed);
      else if (kind < 50) tx.replaceContent(id, from, to, rnd(2) ? inline(typed) : []);
      else if (kind < 60) tx.splitBlock({ blockId: id, offset: from });
      else if (kind < 70) tx.mergeBackward(id);
      else if (kind < 78) tx.moveBlock(id, rnd(2) ? null : pick(ids), rnd(3));
      else if (kind < 86) tx.removeBlock(id);
      else if (kind < 93) tx.setMark(id, from, to, italic, true);
      else tx.insertBlock(null, rnd(3), { id: `A${n++}`, type: "paragraph", props: {}, content: inline(typed) });
      const result = tx.commit();
      log.push(`A ${kind} ${id}[${from},${to})`);
      if (result.changedIds.size === 0) continue;
      state = result.state;
      history.push({ before, after: state, changedIds: result.changedIds, inverseOps: result.inverseOps }, { blockId: id, mergeable: kind < 30 });
    } else {
      const typed = chars(1 + rnd(3));
      const op: Op =
        kind < 60 ? { type: "replaceContent", id, from, to: rnd(2) ? from : to, inlines: rnd(3) ? inline(typed) : [] }
        : kind < 70 ? { type: "setMark", id, from, to, mark: bold, add: true }
        : kind < 80 ? { type: "moveBlock", id, newParentId: rnd(2) ? null : pick(ids), index: rnd(3) }
        : kind < 90 ? { type: "insertBlock", parentId: rnd(2) ? null : pick(ids), index: rnd(3), block: { id: `B${n++}`, type: "paragraph", props: {}, content: inline(typed) } }
        : removes ? { type: "removeBlock", id }
        : { type: "setType", id, blockType: "heading", props: { level: 2 } };
      const was = all();
      const before = state.store;
      const after = applyOp(before, op, r).store;
      state = { ...state, store: after };
      history.rebase([{ op, before, after }]);
      const now = new Set(all());
      for (const c of was) if (!now.has(c)) deletedByB.add(c);
      for (const c of typed) if (now.has(c)) byB.add(c);
      log.push(`B ${JSON.stringify(op)}`);
    }
    check();
  }
  for (let e = history.undo(state.store); e; e = history.undo(state.store)) {
    state = e.state;
    log.push("A undo");
    check();
  }
  const left = new Set(all());
  expect([...left].filter((c) => byA.has(c)), `A's text is gone, seed ${seed}\n${log.join("\n")}`).toEqual([]);
  expect([...left].filter((c) => deletedByB.has(c)), `B's deletions hold, seed ${seed}\n${log.join("\n")}`).toEqual([]);
  if (!removes) expect([...byB].filter((c) => !deletedByB.has(c) && !left.has(c)), `nobody else's text is lost, seed ${seed}\n${log.join("\n")}`).toEqual([]);
}

describe("undo against an oracle", () => {
  it(`${ROUNDS} sessions of overlapping edits: no text of others is lost, none of mine is left`, () => {
    for (let i = 0; i < ROUNDS; i++) overlapping(FIRST_SEED + i);
  }, 600_000);

  it(`${ROUNDS} sessions: undoing all of A's edits leaves exactly B's, redoing brings A's back`, () => {
    for (let i = 0; i < ROUNDS; i++) session(FIRST_SEED + i);
  }, 600_000);
});
