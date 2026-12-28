// Operational transformation for the one part of the op model that is
// position-based: text offsets inside a block (replaceContent). Everything
// else is addressed by block id (or sibling anchors), so concurrent edits to
// different blocks, inserts, moves and deletes commute without transforming.
//
// Text edits are decomposed by the diff (wire.ts) into ATOMS: delete(from,to)
// and insert(at, inlines). The classic insert/delete transformation functions
// below satisfy TP1 (apply(a then it(b,a)) == apply(b then it(a,b))), which is
// all a single-authority protocol needs; a fuzz test in transform.test.ts
// checks it on random plain text.
//
// `it(x, y, xWins)` rewrites `x` so it applies AFTER `y` (both were made
// concurrently from the same state). `xWins` is the tie-break/priority flag:
// the op the authority sequenced first wins (its insert lands first, its
// last-write-wins property survives).

import { canonicalStringify, contentLength } from "@jul-editor/core";
import type { Inline, Mark, Point, Selection, TextInline } from "@jul-editor/core";
import type { WireOp } from "./types.js";

type ContentOp = Extract<WireOp, { type: "replaceContent" }>;

const isContent = (op: WireOp): op is ContentOp => op.type === "replaceContent";
const isInsert = (op: ContentOp): boolean => op.from === op.to;

const lenOf = (op: ContentOp): number => contentLength(op.inlines);

/** Rewrites text atom `a` over concurrent text atom `b` (same block id). */
function itText(a: ContentOp, b: ContentOp, aWins: boolean): WireOp[] {
  const lb = lenOf(b);
  if (isInsert(a)) {
    const p = a.from;
    let np: number;
    if (isInsert(b)) np = p < b.from ? p : p > b.from ? p + lb : aWins ? p : p + lb;
    else if (p <= b.from) np = p;
    else if (p >= b.to) np = p - (b.to - b.from);
    else np = b.from; // inside a range someone else deleted: keep the text where the hole closed
    return a.inlines.length === 0 ? [] : [{ ...a, from: np, to: np }];
  }
  // a is a pure delete [s,e)
  const s = a.from;
  const e = a.to;
  if (isInsert(b)) {
    const q = b.from;
    if (q <= s) return [{ ...a, from: s + lb, to: e + lb }];
    if (q >= e) return [a];
    // a collaborator typed INSIDE the range being deleted: delete around it so
    // their text survives (an insert always wins over a delete)
    return [
      { ...a, from: s, to: q },
      { ...a, from: s + lb, to: s + lb + (e - q) },
    ];
  }
  // delete vs delete: drop the already-deleted overlap
  const overlap = Math.max(0, Math.min(e, b.to) - Math.max(s, b.from));
  const remaining = e - s - overlap;
  if (remaining <= 0) return [];
  const start = s >= b.to ? s - (b.to - b.from) : s >= b.from ? b.from : s;
  return [{ ...a, from: start, to: start + remaining }];
}

type MarkOp = Extract<WireOp, { type: "setMark" }>;
const isMark = (op: WireOp): op is MarkOp => op.type === "setMark";
const keyOf = (m: Mark): string => canonicalStringify(m);

/** Rewrites setMark `m` over a concurrent text atom `t` (same block). Typing
 * strictly INSIDE the range is covered by it (the range grows over the text),
 * typing at either edge is not. A pure delete shrinks the range to what is left. */
function itMarkOverText(m: MarkOp, t: ContentOp): WireOp[] {
  if (isInsert(t)) {
    const p = t.from;
    const len = lenOf(t);
    if (p <= m.from) return [{ ...m, from: m.from + len, to: m.to + len }];
    if (p >= m.to) return [m];
    return [{ ...m, to: m.to + len }];
  }
  const removed = t.to - t.from;
  const map = (o: number) => (o <= t.from ? o : o >= t.to ? o - removed : t.from);
  const from = map(m.from);
  const to = map(m.to);
  return from < to ? [{ ...m, from, to }] : [];
}

/** Rewrites text atom `t` over a concurrent setMark `m`: text typed strictly
 * inside the range takes the mark (or loses it for a remove), edge text does not. */
function itTextOverMark(t: ContentOp, m: MarkOp): WireOp[] {
  if (!isInsert(t) || !(m.from < t.from && t.from < m.to)) return [t];
  const key = keyOf(m.mark);
  const inlines = t.inlines.map((inl: Inline): Inline => {
    if (inl.type !== "text") return inl;
    const run = inl as TextInline;
    const kept = (run.marks ?? []).filter((x) => keyOf(x) !== key);
    const marks = m.add ? [...kept, m.mark] : kept;
    return marks.length ? { type: "text", text: run.text, marks } : { type: "text", text: run.text };
  });
  return [{ ...t, inlines }];
}

/** Two setMarks of the same mark on the same block: the one that loses cuts its
 * overlap with the other, so the later-sequenced one decides every character. */
function itMarkOverMark(x: MarkOp, y: MarkOp): WireOp[] {
  const pieces: MarkOp[] = [];
  if (x.from < Math.min(x.to, y.from)) pieces.push({ ...x, to: Math.min(x.to, y.from) });
  if (Math.max(x.from, y.to) < x.to) pieces.push({ ...x, from: Math.max(x.from, y.to) });
  return pieces;
}

/** Rewrites `x` over concurrent `y`; returns 0..n ops. Non-text ops commute
 * (id addressing) except for the last-write-wins and "target replaced" rules. */
export function it(x: WireOp, y: WireOp, xWins: boolean): WireOp[] {
  if (isMark(x) && "id" in y && x.id === y.id) {
    if (isContent(y)) return itMarkOverText(x, y);
    if (isMark(y)) return xWins && keyOf(x.mark) === keyOf(y.mark) ? itMarkOverMark(x, y) : [x];
    if (y.type === "replaceBlock") return [];
    return [x];
  }
  if (isContent(x)) {
    if (isContent(y) && x.id === y.id) return itText(x, y, xWins);
    if (isMark(y) && x.id === y.id) return itTextOverMark(x, y);
    // the block's whole content was swapped under the edit: the edit's offsets
    // mean nothing any more, whichever order they were sequenced in
    if (y.type === "replaceBlock" && y.id === x.id) return [];
    return [x];
  }
  if ("id" in x && "id" in y && x.id === y.id) {
    // last write wins: the winner (earlier in the sequence) is overridden by
    // the loser that applies after it, so the winner's conflicting part is cut
    // when it is replayed over the loser.
    if (xWins) {
      if (x.type === "setProps" && y.type === "setProps") {
        const keys = new Set([...Object.keys(y.patch), ...(y.unset ?? [])]);
        const patch = Object.fromEntries(Object.entries(x.patch).filter(([k]) => !keys.has(k)));
        const unset = (x.unset ?? []).filter((k) => !keys.has(k));
        return Object.keys(patch).length || unset.length ? [{ ...x, patch, unset }] : [];
      }
      if (
        (x.type === "setType" && y.type === "setType") ||
        (x.type === "moveBlock" && y.type === "moveBlock") ||
        (x.type === "replaceBlock" && y.type === "replaceBlock")
      ) {
        return [];
      }
    }
  }
  return [x];
}

function atoms(ops: WireOp[]): WireOp[] {
  const mixed = (op: WireOp): op is ContentOp => isContent(op) && !isInsert(op) && op.inlines.length > 0;
  if (!ops.some(mixed)) return ops;
  const out: WireOp[] = [];
  for (const op of ops) {
    if (mixed(op)) out.push({ ...op, inlines: [] }, { ...op, to: op.from });
    else out.push(op);
  }
  return out;
}

/** Grid transform of two op lists: returns `as` rewritten to apply after `bs`
 * and `bs` rewritten to apply after `as`. `aWins`: `as` is the earlier-
 * sequenced side. */
export function transformLists(as: WireOp[], bs: WireOp[], aWins: boolean): [WireOp[], WireOp[]] {
  as = atoms(as);
  bs = atoms(bs);
  if (!as.length || !bs.length) return [as, bs];
  if (as.length === 1 && bs.length === 1) return [it(as[0]!, bs[0]!, aWins), it(bs[0]!, as[0]!, !aWins)];

  // Only operations on the same id interact. Keep original slots for replay.
  const rows = new Map<string, { op: WireOp; slot: number }[]>();
  const right: WireOp[][] = bs.map((op, slot) => {
    if (!("id" in op)) return [op];
    let row = rows.get(op.id);
    if (!row) rows.set(op.id, (row = []));
    row.push({ op, slot });
    return [];
  });
  const left: WireOp[] = [];
  const pending: { op: WireOp; start: number }[] = [];
  for (const a of as) {
    const row = "id" in a ? rows.get(a.id) : undefined;
    if (!row?.length) {
      left.push(a);
      continue;
    }
    pending.push({ op: a, start: 0 });
    while (pending.length) {
      const { op, start } = pending.pop()!;
      let x: WireOp | undefined = op;
      for (let i = start; x && i < row.length;) {
        const cell = row[i]!;
        const xs = it(x, cell.op, aWins);
        const ys = it(cell.op, x, !aWins);
        if (ys.length === 1) cell.op = ys[0]!;
        else row.splice(i, 1, ...ys.map((y) => ({ op: y, slot: cell.slot })));
        i += ys.length;
        // Finish the first split piece before crossing the rest with the updated suffix.
        for (let j = xs.length - 1; j > 0; j--) pending.push({ op: xs[j]!, start: i });
        x = xs[0];
      }
      if (x) left.push(x);
    }
  }
  for (const row of rows.values()) for (const { op, slot } of row) right[slot]!.push(op);
  return [left, right.flat()];
}

// ---- point / selection mapping (carets, remote presence) -----------------------

/** Maps a text offset in `blockId` over one op. A caret AT a collaborator's
 * insertion point stays before the inserted text (you keep typing in place). */
export function mapOffset(offset: number, blockId: string, op: WireOp): number {
  if (!isContent(op) || op.id !== blockId) return offset;
  if (isInsert(op)) return offset > op.from ? offset + lenOf(op) : offset;
  if (offset <= op.from) return offset;
  if (offset > op.to) return offset - (op.to - op.from) + lenOf(op);
  return op.from;
}

/** Maps a point over ops; null when its block was removed/replaced. */
export function mapPoint(point: Point, ops: readonly WireOp[], alive: (id: string) => boolean): Point | null {
  let offset = point.offset;
  for (const op of ops) offset = mapOffset(offset, point.blockId, op);
  return alive(point.blockId) ? { blockId: point.blockId, offset } : null;
}

export function mapSelectionOver(selection: Selection | null, ops: readonly WireOp[], alive: (id: string) => boolean): Selection | null {
  if (!selection || selection.type !== "text") return selection;
  const anchor = mapPoint(selection.anchor, ops, alive);
  const focus = mapPoint(selection.focus, ops, alive);
  return anchor && focus ? { type: "text", anchor, focus } : null;
}
