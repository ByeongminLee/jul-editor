// Undoing (or redoing) a local edit after remote edits arrived.
//
// Not a replay of remote ops on an old snapshot: their offsets and indexes
// belong to a later document, so a replay deletes or marks the wrong text.
// Instead one local edit is taken back from the CURRENT document by a three-way
// merge. For an undo `base` is the document right after the edit, `target`
// right before it and `current` what is on screen (`base` plus remote edits);
// a redo swaps the first two. What the edit changed between base and target is
// changed back; everything else stays as it is on screen.
//
// Text is merged by character identity. An Align says, for the blocks whose
// text changed between two documents, which characters are the same ones, also
// when a split or a merge carried them to another block.
//
// Rules where a remote edit overlaps the edit being undone:
//  - text a collaborator typed is never removed. If it sits in a block that the
//    undo takes away, it moves along with the character it was typed next to;
//    with no such character left, the block stays and holds only that text.
//  - text I replaced or deleted comes back, also when a collaborator deleted
//    what surrounded it: nobody but me deleted that text.
//  - text a collaborator deleted stays deleted, and so does a block they
//    removed, with whatever I would have put back inside it.
//  - text that comes back takes a mark they set only if the characters on both
//    sides of it, in its own block, got that mark.
//  - a block's position, type or single prop that a collaborator changed too
//    keeps their value.

import { canonicalStringify, normalizeCodeContent, normalizeInline, normalizeProps, sanitizeBlockProps } from "../model/canonical.js";
import type { Registry } from "../model/schema.js";
import type { Inline, Json, Mark, TextInline } from "../model/types.js";
import { applyOp } from "./ops.js";
import { canAdmit, collectSubtreeIds, commitPatch, containerInfo, contentLength } from "./store.js";
import { cellGridPosition, tableGrid } from "./table/grid.js";
import { cellSpan } from "./table/shared.js";
import type { BlockRecord, Op, Point, Selection, Store } from "./types.js";

/** One op with the documents around it. */
export interface Step {
  op: Op;
  before: Store;
  after: Store;
}

type Seq = number[]; // one id per content offset; see Align for negative ones

/** Character identity between two documents, `l` (earlier) and `r` (later). A
 * block in neither map has the same text in both; null: the block is absent.
 * In `r` a deleted character leaves its negated id behind: text I put back later
 * finds its exact place by it. Those marks take no offset. */
export interface Align {
  l: Map<string, Seq | null>;
  r: Map<string, Seq | null>;
  /** blocks that were moved between the two */
  moved: Set<string>;
}

let nextUnit = 1;
const fresh = (n: number): Seq => Array.from({ length: n }, () => nextUnit++);

export const emptyAlign = (): Align => ({ l: new Map(), r: new Map(), moved: new Set() });
const live = (seq: Seq): Seq => seq.filter((u) => u > 0);
export const invert = (a: Align): Align => ({ l: new Map([...a.r].map(([id, seq]) => [id, seq && live(seq)])), r: a.l, moved: a.moved });

// ---- characters ----------------------------------------------------------------

interface Unit {
  /** one UTF-16 unit, or a non-text inline */
  c: string | Inline;
  marks: readonly Mark[];
}

const NO_MARKS: readonly Mark[] = [];

function unitsOf(content: readonly Inline[] | undefined): Unit[] {
  const out: Unit[] = [];
  for (const inl of content ?? []) {
    if (inl.type !== "text") out.push({ c: inl, marks: NO_MARKS });
    else {
      const t = inl as TextInline;
      for (let i = 0; i < t.text.length; i++) out.push({ c: t.text[i]!, marks: t.marks ?? NO_MARKS });
    }
  }
  return out;
}

function toInlines(units: readonly Unit[]): Inline[] {
  const out: Inline[] = [];
  let last: { run: TextInline; marks: readonly Mark[] } | null = null;
  for (const u of units) {
    if (typeof u.c !== "string") {
      out.push(u.c);
      last = null;
    } else if (last && last.marks === u.marks) last.run.text += u.c;
    else {
      const run: TextInline = u.marks.length ? { type: "text", text: u.c, marks: [...u.marks] } : { type: "text", text: u.c };
      out.push(run);
      last = { run, marks: u.marks };
    }
  }
  return out;
}

const same = (a: unknown, b: unknown): boolean => a === b || canonicalStringify(a) === canonicalStringify(b);
const sameUnit = (a: Unit, b: Unit): boolean => a.c === b.c || (typeof a.c !== "string" && typeof b.c !== "string" && same(a.c, b.c));

/** Whether a unit is the first (0xd800) or second (0xdc00) half of a surrogate pair. */
const isHalf = (u: Unit, half: 0xd800 | 0xdc00): boolean => typeof u.c === "string" && (u.c.charCodeAt(0) & 0xfc00) === half;
/** Appends in a loop: spreading a very long list into push() overflows the call stack. */
const append = (out: Seq, ids: Seq): void => {
  for (const u of ids) out.push(u);
};

function commonPrefix(a: readonly Unit[], b: readonly Unit[]): number {
  let n = 0;
  while (n < a.length && n < b.length && sameUnit(a[n]!, b[n]!)) n++;
  return n > 0 && isHalf(a[n - 1]!, 0xd800) ? n - 1 : n; // an emoji is one character: never keep half of it
}

function commonSuffix(a: readonly Unit[], b: readonly Unit[], skip = 0): number {
  let n = 0;
  while (n < a.length - skip && n < b.length - skip && sameUnit(a[a.length - 1 - n]!, b[b.length - 1 - n]!)) n++;
  return n > 0 && isHalf(a[a.length - n]!, 0xdc00) ? n - 1 : n;
}

// ---- building alignments ---------------------------------------------------------

const lengthIn = (s: Store, id: string): number => contentLength(s.records.get(id)?.content);

/** Starts tracking block `id`, unchanged so far; `s` is the later document. */
function touch(a: Align, id: string, s: Store): void {
  if (a.l.has(id)) return;
  const ids = s.records.has(id) ? fresh(lengthIn(s, id)) : null;
  a.l.set(id, ids);
  a.r.set(id, ids && [...ids]);
}

interface Run {
  id: string;
  ids: Seq;
  units: Unit[];
}

/** Extends `a` in place with one batch of ops applied to its later document.
 * Costs the size of the touched blocks, whatever the size of the document. */
export function advance(a: Align, steps: readonly Step[]): void {
  const gone: Run[] = [];
  const came: Run[] = [];
  const reborn = new Set<string>(); // blocks this batch created or removed
  for (const { op, before, after } of steps) {
    if (before === after) continue;
    if (op.type === "moveBlock") a.moved.add(op.id);
    const inPlace = op.type === "replaceBlock" && before.records.get(op.id)?.childIds.length === 0 && after.records.get(op.id)?.childIds.length === 0;
    if (op.type === "insertBlock" || op.type === "removeBlock" || (op.type === "replaceBlock" && !inPlace)) {
      const root = op.type === "insertBlock" ? op.block.id : op.id;
      const old = before.records.has(root) ? collectSubtreeIds(before, root) : [];
      const now = after.records.has(root) ? collectSubtreeIds(after, root) : [];
      for (const id of new Set([...old, ...now])) touch(a, id, before);
      for (const id of old) {
        gone.push({ id, ids: live(a.r.get(id) ?? []), units: unitsOf(before.records.get(id)!.content) });
        a.r.set(id, null);
        reborn.add(id);
      }
      for (const id of now) {
        const units = unitsOf(after.records.get(id)!.content);
        const ids = fresh(units.length);
        a.r.set(id, ids);
        came.push({ id, ids, units });
        reborn.add(id);
      }
    } else if (op.type === "replaceContent" || op.type === "setType" || op.type === "replaceBlock") {
      touch(a, op.id, before);
      const old = unitsOf(before.records.get(op.id)!.content);
      const now = unitsOf(after.records.get(op.id)!.content);
      let from: number;
      let to: number; // [from, to) of `old` was replaced
      if (op.type === "replaceContent") {
        from = Math.max(0, Math.min(op.from, old.length));
        to = Math.max(from, Math.min(op.to, old.length));
        // the same text put back (undoing a mark over mixed runs does that) keeps its identity
        const cut = old.slice(from, to);
        const put = now.slice(from, now.length - (old.length - to));
        const head = commonPrefix(cut, put);
        to -= commonSuffix(cut, put, head);
        from += head;
      } else {
        from = commonPrefix(old, now); // a code block spells inlines out as text
        to = old.length - commonSuffix(old, now, from);
      }
      const added = now.length - (old.length - (to - from));
      const ids = fresh(added);
      const out = splice(a.r.get(op.id)!, from, to, ids);
      a.r.set(op.id, out.seq);
      if (to > from) gone.push({ id: op.id, ids: out.cut, units: old.slice(from, to) });
      if (added > 0) came.push({ id: op.id, ids, units: now.slice(from, from + added) });
    }
  }
  carryOver(a, gone, came, reborn);
}

/** Replaces the characters at offsets [from, to) by `ids`, leaving marks for them. */
function splice(seq: Seq, from: number, to: number, ids: Seq): { seq: Seq; cut: Seq } {
  const out: Seq = [];
  const cut: Seq = [];
  let offset = 0;
  if (from === 0) append(out, ids);
  for (const u of seq) {
    if (u < 0) {
      out.push(u);
      continue;
    }
    if (offset >= from && offset < to) {
      out.push(-u);
      cut.push(u);
    } else out.push(u);
    if (++offset === from) append(out, ids);
  }
  return { seq: out, cut };
}

/** A split deletes a block's tail and inserts the same text in a new block; a
 * merge does the reverse. Text that left one place and arrived in another in
 * the same batch, with a created or removed block on either side, keeps its
 * identity. One side may have more in front of it (a paste, a cut range). */
function carryOver(a: Align, gone: Run[], came: Run[], reborn: ReadonlySet<string>): void {
  const rename = new Map<number, number>();
  const used = new Set<Run>();
  for (const c of came) {
    if (c.ids.length === 0) continue;
    for (const g of gone) {
      if (used.has(g) || g.ids.length === 0 || !(reborn.has(c.id) || reborn.has(g.id))) continue;
      const n = commonSuffix(g.units, c.units);
      if (n < Math.min(g.units.length, c.units.length)) continue;
      for (let i = 1; i <= n; i++) rename.set(c.ids[c.ids.length - i]!, g.ids[g.ids.length - i]!);
      used.add(g);
      break;
    }
  }
  if (rename.size === 0) return;
  // only a run still in place takes over an identity, and an identity lives in one place
  const taken = new Set<number>();
  const blocks = new Set([...came, ...gone].map((x) => x.id));
  for (const id of blocks) for (const u of a.r.get(id) ?? []) if (!rename.has(u)) taken.add(u);
  for (const id of blocks) {
    const seq = a.r.get(id);
    if (!seq) continue;
    a.r.set(id, seq.map((u) => {
      const to = rename.get(u);
      if (to === undefined || taken.has(to)) return u;
      taken.add(to);
      return to;
    }));
  }
  for (const id of blocks) {
    const seq = a.r.get(id);
    if (seq) a.r.set(id, seq.filter((u) => u > 0 || !taken.has(-u)));
  }
}

/** The alignment from `from` to `to`, which `ops` turned it into. A block the
 * ops do not account for is compared by its common start and end. */
export function alignOps(from: Store, to: Store, ops: readonly Op[], registry: Registry): Align {
  const a = emptyAlign();
  let before = from;
  advance(a, ops.map((op) => {
    const { store: after } = applyOp(before, op, registry);
    const step = { op, before, after };
    before = after;
    return step;
  }));
  for (const id of new Set([...from.records.keys(), ...to.records.keys()])) {
    if (from.records.get(id) === to.records.get(id)) continue;
    const known = a.l.has(id) ? (a.r.get(id) && live(a.r.get(id)!)) : from.records.has(id) ? { length: lengthIn(from, id) } : null;
    if (to.records.has(id) ? known?.length === lengthIn(to, id) : known === null) continue;
    a.l.delete(id);
    touch(a, id, from);
    const seq = a.l.get(id) ?? [];
    const old = unitsOf(from.records.get(id)?.content);
    const now = unitsOf(to.records.get(id)?.content);
    const head = commonPrefix(old, now);
    const tail = commonSuffix(old, now, head);
    a.r.set(id, to.records.has(id) ? splice(seq, head, old.length - tail, fresh(now.length - head - tail)).seq : null);
  }
  return a;
}

/** Extends `a` in place by `next`, whose earlier document is `a`'s later one. */
export function extend(a: Align, next: Align): void {
  const rename = new Map<number, number>();
  // marks of characters deleted earlier stay behind whatever they followed
  const atStart = new Map<string, Seq>();
  const after = new Map<number, Seq>();
  for (const [id, seq] of next.l) {
    if (!a.l.has(id)) {
      a.l.set(id, seq);
      a.r.set(id, seq);
      continue;
    }
    let marks: Seq = [];
    let offset = 0;
    atStart.set(id, marks);
    for (const u of a.r.get(id) ?? []) {
      if (u < 0) marks.push(u);
      else {
        rename.set(seq![offset++]!, u);
        after.set(u, (marks = []));
      }
    }
  }
  for (const [id, seq] of next.r) {
    if (!seq) a.r.set(id, null);
    else {
      a.r.set(id, [
        ...(atStart.get(id) ?? []),
        ...seq.flatMap((v) => {
          const u = rename.get(Math.abs(v)) ?? Math.abs(v);
          return [v < 0 ? -u : u, ...(after.get(u) ?? [])];
        }),
      ]);
    }
  }
  for (const id of next.moved) a.moved.add(id);
}

/** `offset` of `point` carried from the earlier to the later document. */
function mapPoint(p: Point, a: Align, store: Store): Point | null {
  const l = a.l.get(p.blockId);
  if (!l) return store.records.has(p.blockId) ? p : null;
  const at = new Map<number, Point>();
  for (const [blockId, seq] of a.r) if (seq) live(seq).forEach((u, offset) => at.set(u, { blockId, offset }));
  for (let i = p.offset - 1; i >= 0; i--) {
    const q = at.get(l[i]!);
    if (q) return { blockId: q.blockId, offset: q.offset + 1 };
  }
  for (let i = Math.max(0, p.offset); i < l.length; i++) {
    const q = at.get(l[i]!);
    if (q) return q;
  }
  return store.records.has(p.blockId) ? { blockId: p.blockId, offset: 0 } : null;
}

export function mapSelection(sel: Selection | null, a: Align, store: Store): Selection | null {
  if (sel?.type === "block") {
    const ids = sel.ids.filter((id) => store.records.has(id));
    return ids.length ? { ...sel, ids } : null;
  }
  if (sel?.type !== "text") return sel && store.records.has(sel.tableId) ? sel : null;
  const anchor = mapPoint(sel.anchor, a, store);
  const focus = mapPoint(sel.focus, a, store);
  return anchor && focus ? { type: "text", anchor, focus } : null;
}

// ---- the merge ---------------------------------------------------------------------

export interface Merge {
  store: Store;
  /** records that differ from `current` */
  changedIds: Set<string>;
  /** current -> result: what taking the edit back did */
  fromCurrent: Align;
  /** target -> result: the remote edits, as seen from `target` */
  fromTarget: Align;
  /** blocks that exist again */
  restored: Set<string>;
}

const siblingIds = (s: Store, parentId: string | null): readonly string[] => (parentId === null ? s.rootIds : (s.records.get(parentId)?.childIds ?? []));

/** `current` with the change base -> target applied (see the top of the file).
 * `mine` aligns base with target, `theirs` aligns base with current. */
export function mergeEdit(base: Store, target: Store, current: Store, mine: Align, theirs: Align, registry: Registry): Merge {
  const A = base.records;
  const B = target.records;
  const C = current.records;

  // -- which blocks exist --
  const restored = new Set<string>();
  const exists = (id: string | null): boolean => id === null || C.has(id) || restored.has(id);
  const order: string[] = []; // target, parents first
  const visit = (id: string): void => {
    order.push(id);
    const rec = B.get(id)!;
    if (!A.has(id) && !C.has(id) && exists(rec.parentId)) {
      const box = rec.parentId === null || C.has(rec.parentId) ? containerInfo(current, rec.parentId, registry) : null;
      if (!box || canAdmit(registry, rec.type, box.type, box.children)) restored.add(id);
    }
    rec.childIds.forEach(visit);
  };
  target.rootIds.forEach(visit);

  // -- text: one id space for the three documents --
  const a = new Map<string, Seq | null>();
  const b = new Map<string, Seq | null>();
  const c = new Map<string, Seq | null>();
  const keys = new Set([...mine.l.keys(), ...theirs.l.keys()]);
  for (const id of order) if (A.has(id) && C.has(id) && A.get(id)!.content !== B.get(id)!.content && !same(A.get(id)!.content, B.get(id)!.content)) keys.add(id); // marks only
  const rename = new Map<number, number>();
  for (const id of keys) {
    const seq = mine.l.has(id) ? mine.l.get(id)! : theirs.l.has(id) ? theirs.l.get(id)! : fresh(lengthIn(base, id));
    a.set(id, seq);
    if (mine.l.has(id)) theirs.l.get(id)?.forEach((u, i) => rename.set(u, seq![i]!));
  }
  for (const id of keys) {
    const to = mine.r.has(id) ? mine.r.get(id)! : a.get(id)!;
    b.set(id, to && live(to));
    const seq = theirs.r.has(id) ? theirs.r.get(id)! : a.get(id)!;
    c.set(id, seq && seq.map((v) => {
      const u = rename.get(Math.abs(v)) ?? Math.abs(v);
      return v < 0 ? -u : u;
    }));
  }
  type At = { id: string; i: number };
  const index = (m: Map<string, Seq | null>): Map<number, At> => {
    const out = new Map<number, At>();
    for (const [id, seq] of m) if (seq) live(seq).forEach((u, i) => out.set(u, { id, i }));
    return out;
  };
  const inA = index(a);
  const inB = index(b);
  const inC = index(c);

  const marks = new Map<number, string>(); // characters they deleted, and the block that has the mark
  for (const [id, seq] of c) for (const u of seq ?? []) if (u < 0) marks.set(-u, id);

  /** The block a base character (or its mark) belongs in; null when it goes away. */
  const home = (u: number): string | null => {
    const was = inA.get(u)!.id;
    const now = inC.get(u)?.id ?? marks.get(u);
    const to = inB.get(u)?.id;
    if (now === undefined || to === undefined) return null;
    return to !== was && now === was && exists(to) ? to : now;
  };

  const x = new Map<string, Seq>();
  const at = new Map<number, string>(); // block each placed character (or its mark) is in
  const ahead = new Map<number, Seq>(); // remote text that travels with a character
  const behind = new Map<number, Seq>();
  for (const [id, seq] of c) {
    if (!seq) continue;
    const homes = seq.map((u) => (inA.has(Math.abs(u)) ? home(Math.abs(u)) : null));
    const right: number[] = []; // index of the nearest surviving character to the right
    for (let i = seq.length - 1, r = -1; i >= 0; i--) {
      right[i] = r;
      if (homes[i] !== null) r = i;
    }
    const out: Seq = [];
    let left = -1;
    seq.forEach((u, i) => {
      if (inA.has(Math.abs(u))) {
        if (homes[i] === null) return;
        left = i;
        if (homes[i] !== id) return;
      } else {
        const next = left >= 0 ? left : right[i]!;
        if (next >= 0 && homes[next] !== id) {
          const side = left >= 0 ? behind : ahead;
          const host = Math.abs(seq[next]!);
          const list = side.get(host);
          if (list) list.push(u);
          else side.set(host, [u]);
          return;
        }
      }
      out.push(u);
      at.set(Math.abs(u), id);
    });
    x.set(id, out);
  }
  for (const id of restored) if (!x.has(id)) x.set(id, []);
  for (const [id, seq] of b) {
    if (!seq) continue;
    let prev: number | null = null;
    let run: Seq = [];
    const flush = (next: number | null): void => {
      if (run.length === 0) return;
      const anchor = prev ?? next;
      const block = anchor === null ? id : at.get(anchor)!;
      const out = x.get(block);
      if (out) {
        let i = anchor === null ? out.length : out.findIndex((u) => Math.abs(u) === anchor) + (prev === null ? 0 : 1);
        // the tail of a split rejoins behind what they typed at the end of the first half
        if (prev !== null && run.some((u) => inA.has(Math.abs(u)))) while (i < out.length && !inA.has(Math.abs(out[i]!)) && !inB.has(Math.abs(out[i]!))) i++;
        x.set(block, [...out.slice(0, i), ...run, ...out.slice(i)]);
        for (const u of run) at.set(Math.abs(u), block);
        prev = Math.abs(run[run.length - 1]!);
      }
      run = [];
    };
    for (const u of seq) {
      if (at.has(u)) {
        flush(u);
        prev = u;
      } else if (!inA.has(u) || home(u) === id) {
        append(run, ahead.get(u) ?? []);
        run.push(marks.has(u) ? -u : u);
        append(run, behind.get(u) ?? []);
      }
    }
    flush(null);
  }

  const length = (id: string): number => (x.has(id) ? live(x.get(id)!).length : lengthIn(current, id));

  // -- structure --
  const parent = new Map<string, string | null>(); // only what differs from current
  const kids = new Map<string | null, string[]>();
  const parentOf = (id: string): string | null => (parent.has(id) ? parent.get(id)! : (C.get(id)?.parentId ?? null));
  const kidsOf = (id: string | null): string[] => {
    let list = kids.get(id);
    if (!list) kids.set(id, (list = [...siblingIds(current, id)]));
    return list;
  };
  const detach = (id: string): void => {
    const list = kidsOf(parentOf(id));
    list.splice(list.indexOf(id), 1);
  };
  const typeOf = (id: string): string => (C.get(id) ?? B.get(id)!).type;
  const place = new Set<string>();
  for (const id of order) {
    const now = C.get(id);
    const was = A.get(id);
    const to = B.get(id)!;
    if (restored.has(id)) place.add(id);
    else if (now && was && (mine.moved.has(id) || was.parentId !== to.parentId) && !theirs.moved.has(id) && now.parentId === was.parentId && exists(to.parentId)) {
      const box = to.parentId === null ? null : typeOf(to.parentId);
      if (canAdmit(registry, now.type, box, box === null ? "any" : (registry.blocks.get(box)?.children ?? "none"))) place.add(id);
    }
  }
  for (const id of place) {
    if (!C.has(id)) continue;
    // never into its own subtree (a collaborator may have nested the old parent under it)
    const seen = new Set<string>(); // a loop further up is broken at its own members' turn
    let up: string | null = B.get(id)!.parentId;
    while (up !== null && up !== id && !seen.has(up)) {
      seen.add(up);
      up = place.has(up) ? B.get(up)!.parentId : parentOf(up);
    }
    if (up === id) place.delete(id);
  }
  for (const id of place) if (C.has(id)) detach(id);
  const unplaced = new Set(place);
  for (const id of order) {
    if (!place.has(id)) continue;
    const p = B.get(id)!.parentId;
    const list = kidsOf(p);
    const siblings = siblingIds(target, p);
    const i = siblings.indexOf(id);
    const anchors = (s: string): boolean => !unplaced.has(s) && !theirs.moved.has(s) && list.includes(s);
    // next to the nearest sibling (or end of the list) that is still where it was
    let spot = list.length;
    for (let d = 1; d <= siblings.length; d++) {
      const prev = siblings[i - d];
      const next = siblings[i + d];
      if (prev !== undefined && anchors(prev)) spot = list.indexOf(prev) + 1;
      else if (next !== undefined && anchors(next)) spot = list.indexOf(next);
      else if (i + d === siblings.length) spot = list.length;
      else if (i - d === -1) spot = 0;
      else continue;
      break;
    }
    list.splice(spot, 0, id);
    parent.set(id, p);
    unplaced.delete(id);
  }
  // blocks the edit had created go away, unless they hold something of someone else's
  const removed = new Set<string>();
  const { cells: keptCells, spans: keptSpans } = keptSplits(base, target, registry, (id) => C.has(id) && length(id) > 0);
  const takeAway = (id: string): void => {
    for (const k of [...kidsOf(id)]) takeAway(k);
    if (!A.has(id) || B.has(id) || !C.has(id) || keptCells.has(id) || length(id) > 0 || kidsOf(id).length) return;
    if (parentOf(id) === null && kidsOf(null).length === 1) return; // never an empty document
    detach(id);
    removed.add(id);
  };
  for (const id of A.keys()) if (!B.has(id) && C.has(id) && !removed.has(id)) takeAway(id);

  // -- records --
  const cache = new Map<Store, Map<string, Unit[]>>();
  const unit = (s: Store, p: At): Unit => {
    let m = cache.get(s);
    if (!m) cache.set(s, (m = new Map()));
    let list = m.get(p.id);
    if (!list) m.set(p.id, (list = unitsOf(s.records.get(p.id)?.content)));
    return list[p.i]!;
  };
  function content(seq: Seq): Unit[] {
    // the nearest base character before and after each offset
    const before: (number | null)[] = [];
    const after: (number | null)[] = [];
    for (let i = 0, last: number | null = null; i < seq.length; i++) {
      before[i] = last;
      if (inA.has(seq[i]!)) last = seq[i]!;
    }
    for (let i = seq.length - 1, last: number | null = null; i >= 0; i--) {
      after[i] = last;
      if (inA.has(seq[i]!)) last = seq[i]!;
    }
    return seq.map((u, i): Unit => {
      const p = inC.get(u);
      if (p && inA.has(u)) {
        const was = unit(base, inA.get(u)!);
        const to = unit(target, inB.get(u)!);
        const now = unit(current, p);
        return { c: typeof now.c !== "string" && same(now.c, was.c) ? to.c : now.c, marks: withMarks(now.marks, [was.marks, to.marks]) };
      }
      // remote text inside my mark, or my text inside their mark: follows its two neighbours
      const own = p ? unit(current, p) : unit(target, inB.get(u)!);
      const l = before[i]!;
      const r = after[i]!;
      if (l === null || r === null) return own;
      const other = p ? target : current;
      const where = p ? inB : inC;
      return { c: own.c, marks: withMarks(own.marks, [unit(base, inA.get(l)!).marks, unit(other, where.get(l)!).marks], [unit(base, inA.get(r)!).marks, unit(other, where.get(r)!).marks]) };
    });
  }

  const updated = new Map<string, BlockRecord | null>();
  for (const id of removed) updated.set(id, null);
  const patch = (id: string, change: Partial<BlockRecord>): void => {
    updated.set(id, { ...(updated.get(id) ?? C.get(id) ?? { ...B.get(id)!, childIds: [] }), ...change });
  };
  for (const id of order) {
    const now = C.get(id);
    const was = A.get(id);
    const to = B.get(id)!;
    if (restored.has(id)) patch(id, {});
    if (!now || !was || (was.type === to.type && same(was.props, to.props))) continue;
    const spec = registry.blocks.get(to.type);
    const p = parentOf(id);
    const box = p === null ? null : typeOf(p);
    const fits =
      (spec?.content !== "none" || length(id) === 0) &&
      (spec?.children !== "none" || kidsOf(id).length === 0) &&
      canAdmit(registry, to.type, box, box === null ? "any" : (registry.blocks.get(box)?.children ?? "none"));
    const type = now.type === was.type && fits ? to.type : now.type;
    if (type !== to.type && was.type !== to.type) continue; // their type, or the only one that can hold their text
    const props: Record<string, Json> = { ...now.props };
    for (const key of new Set([...Object.keys(was.props), ...Object.keys(to.props)])) {
      if (keptSpans.has(id) && (key === "colspan" || key === "rowspan")) continue;
      if (same(was.props[key], to.props[key]) || !same(now.props[key], was.props[key])) continue;
      if (to.props[key] === undefined) delete props[key];
      else props[key] = to.props[key]!;
    }
    patch(id, { type, props: sanitizeBlockProps(type, normalizeProps(props, registry.blocks.get(type)?.props ?? {})) });
  }
  for (const [id, seq] of x) {
    if (removed.has(id) || !exists(id)) continue;
    const type = updated.get(id)?.type ?? typeOf(id);
    const kind = registry.blocks.get(type)?.content;
    const now = C.get(id)?.content;
    if (kind === "none") {
      if (updated.has(id)) {
        const { content: _none, ...rec } = updated.get(id)!;
        updated.set(id, rec);
      }
      continue;
    }
    const units = content(live(seq));
    if (kind === "code") {
      // an inline put back into code is spelled out as text, one id per character
      let i = 0;
      x.set(id, seq.flatMap((u) => {
        const c = u < 0 ? "" : units[i++]!.c;
        return typeof c === "string" ? [u] : fresh(contentLength(normalizeCodeContent([c])));
      }));
    }
    const next = kind === "code" ? normalizeCodeContent(toInlines(units)) : normalizeInline(toInlines(units), registry);
    if (!C.has(id) || type !== typeOf(id) || !same(next, now ?? [])) patch(id, { content: next });
  }
  for (const [id, p] of parent) if (C.get(id)?.parentId !== p || !C.has(id)) patch(id, { parentId: p });
  for (const [id, list] of kids) if (id !== null && !removed.has(id) && !same(list, C.get(id)?.childIds ?? [])) patch(id, { childIds: list });
  const roots = kids.get(null);
  const { store, changedIds } = commitPatch(current, updated, roots && !same(roots, current.rootIds) ? roots : current.rootIds);

  const seqX = new Map<string, Seq | null>();
  for (const id of keys) seqX.set(id, store.records.has(id) ? (x.get(id) ?? []) : null);
  return { store, changedIds, restored, fromCurrent: { l: new Map([...c].map(([id, seq]) => [id, seq && live(seq)])), r: seqX, moved: mine.moved }, fromTarget: { l: b, r: new Map(seqX), moved: new Set(theirs.moved) } };
}

/** Merged cells the edit had split (base -> target merges them again) where a collaborator wrote in one
 * of the new cells. That split stays: merging over a cell that is kept would make the row too wide. */
function keptSplits(base: Store, target: Store, registry: Registry, hasText: (id: string) => boolean): { cells: Set<string>; spans: Set<string> } {
  const cells = new Set<string>();
  const spans = new Set<string>();
  for (const [id, was] of base.records) {
    const to = target.records.get(id);
    if (was.type !== "tableCell" || !to || to === was) continue;
    const cols = cellSpan(to, "colspan", registry);
    const rows = cellSpan(to, "rowspan", registry);
    if (cols <= cellSpan(was, "colspan", registry) && rows <= cellSpan(was, "rowspan", registry)) continue;
    const pos = cellGridPosition(base, registry, id);
    if (!pos) continue;
    const covered = new Set<string>();
    for (const row of tableGrid(base, registry, pos.tableId).slice(pos.row, pos.row + rows)) {
      for (const g of row.slice(pos.col, pos.col + cols)) if (g && g.cellId !== id && !target.records.has(g.cellId)) covered.add(g.cellId);
    }
    if (![...covered].some(hasText)) continue;
    spans.add(id);
    for (const c of covered) cells.add(c);
  }
  return { cells, spans };
}

/** Marks a character has at most one of: a value a collaborator set wins over the one put back. */
const SINGLE_VALUE: ReadonlySet<string> = new Set(["link", "highlight", "textColor", "fontFamily", "fontSize"]);

/** `own` plus the marks that every [before, after] pair gained, minus those that every pair lost. */
function withMarks(own: readonly Mark[], ...changes: [readonly Mark[], readonly Mark[]][]): readonly Mark[] {
  const has = (list: readonly Mark[], m: Mark): boolean => list.some((n) => same(n, m));
  const theirs = (m: Mark): boolean => SINGLE_VALUE.has(m.type) && own.some((n) => n.type === m.type && !changes.some(([p]) => has(p, n)));
  const gained = changes[0]![1].filter((m) => !has(own, m) && !theirs(m) && changes.every(([p, q]) => !has(p, m) && has(q, m)));
  const lost = changes[0]![0].filter((m) => has(own, m) && changes.every(([p, q]) => has(p, m) && !has(q, m)));
  return gained.length || lost.length ? [...own.filter((m) => !has(lost, m)), ...gained] : own;
}
