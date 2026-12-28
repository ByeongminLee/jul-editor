// Store <-> wire ops. Local edits reach the sync layer as plain before/after
// stores (typing, commands, undo/redo, setDoc all end as a store change), so
// ONE function turns any store change into wire ops. That is deliberately the
// only outbound path: undo/redo and programmatic edits are replicated exactly
// like typing, and no core change is needed to observe ops.

import { applyOp, canonicalStringify, collectSubtreeIds, contentLength, sliceContent } from "@jul-editor/core";
import type { Block, BlockRecord, Inline, Json, Mark, Op, Registry, Store, TextInline } from "@jul-editor/core";
import type { WireOp } from "./types.js";

/** `to` of a "delete everything after `from`" atom; JSON-safe (no Infinity). */
export const TO_END = Number.MAX_SAFE_INTEGER;

// ---- equality -------------------------------------------------------------------

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((v, i) => deepEqual(v, bb[i]));
  }
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

function sameRecord(a: BlockRecord, b: BlockRecord): boolean {
  return (
    a === b ||
    (a.type === b.type &&
      a.parentId === b.parentId &&
      deepEqual(a.childIds, b.childIds) &&
      deepEqual(a.props, b.props) &&
      deepEqual(a.content ?? [], b.content ?? []))
  );
}

/** Structural store equality (content undefined == []). */
export function sameStore(a: Store, b: Store): boolean {
  if (a === b) return true;
  if (a.records.size !== b.records.size || !deepEqual(a.rootIds, b.rootIds)) return false;
  for (const [id, rec] of a.records) {
    const other = b.records.get(id);
    if (!other || !sameRecord(rec, other)) return false;
  }
  return true;
}

// ---- text diff ----------------------------------------------------------------------

interface Unit {
  c: string | null; // one code point or a non-text inline
  end: number; // UTF-16 offset
  k: string;
  marks: Map<string, Mark>;
}

function toUnits(content: readonly Inline[] | undefined): Unit[] {
  const out: Unit[] = [];
  let end = 0;
  for (const inl of content ?? []) {
    if (inl.type === "text") {
      const t = inl as TextInline;
      const marks = new Map((t.marks ?? []).map((m) => [canonicalStringify(m), m]));
      const k = [...marks.keys()].join(",");
      for (const c of t.text) {
        end += c.length;
        out.push({ c, end, k, marks });
      }
    } else out.push({ c: null, end: ++end, k: canonicalStringify(inl), marks: new Map() });
  }
  return out;
}

/** Compare marks once per run boundary and extend adjacent changes. */
function markRuns(id: string, a: readonly Unit[], b: readonly Unit[]): WireOp[] {
  type MarkOp = Extract<WireOp, { type: "setMark" }>;
  const last = new Map<string, MarkOp>();
  const ops: MarkOp[] = [];
  for (let i = 0; i < a.length;) {
    const from = a[i - 1]?.end ?? 0;
    const before = a[i]!.marks;
    const after = b[i]!.marks;
    while (i < a.length && a[i]!.marks === before && b[i]!.marks === after) i++;
    const to = a[i - 1]!.end;
    for (const add of [false, true]) {
      const other = add ? before : after;
      for (const [key, mark] of add ? after : before) {
        if (other.has(key)) continue;
        const prior = last.get(key);
        if (prior?.to === from && prior.add === add) prior.to = to;
        else {
          const op: MarkOp = { type: "setMark", id, from, to, mark, add };
          ops.push(op);
          last.set(key, op);
        }
      }
    }
  }
  return ops;
}

const sameUnit = (a: Unit, b: Unit) => a.c === b.c && a.k === b.k;

/** Trim common ends, then preserve matching islands in short edits. */
function diffContent(id: string, before: Inline[] | undefined, after: Inline[] | undefined): WireOp[] {
  if (before === after || deepEqual(before ?? [], after ?? [])) return [];
  const a = toUnits(before);
  const b = toUnits(after);
  if (a.length === b.length && a.every((u, i) => u.c === b[i]!.c && (u.c !== null || u.k === b[i]!.k))) return markRuns(id, a, b);
  let p = 0;
  const max = Math.min(a.length, b.length);
  while (p < max && sameUnit(a[p]!, b[p]!)) p++;
  let x = a.length;
  let y = b.length;
  while (x > p && y > p && sameUnit(a[x - 1]!, b[y - 1]!)) { x--; y--; }

  // Backtrack right to left so earlier offsets stay valid.
  const ops: WireOp[] = [];
  function emit(i: number, j: number) {
    const from = a[i - 1]?.end ?? 0;
    if (x > i) ops.push({ type: "replaceContent", id, from, to: a[x - 1]!.end, inlines: [] });
    if (y > j) ops.push({ type: "replaceContent", id, from, to: from, inlines: sliceContent(after!, b[j - 1]?.end ?? 0, b[y - 1]!.end) });
  }
  const m = x - p;
  const n = y - p;
  if (m && n && Math.max(m, n) <= 256) {
    const lcs = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        lcs[i]![j] = sameUnit(a[p + i - 1]!, b[p + j - 1]!)
          ? 1 + lcs[i - 1]![j - 1]!
          : Math.max(lcs[i - 1]![j]!, lcs[i]![j - 1]!);
      }
    }
    let i = m;
    let j = n;
    while (i && j) {
      let run = 0;
      let atom = false; // a mention or chip is worth keeping on its own
      while (run < i && run < j && sameUnit(a[p + i - run - 1]!, b[p + j - run - 1]!)) atom = a[p + i - ++run]!.c === null || atom;
      if (run) {
        // An island shorter than the edit beside it is a chance match: a rewritten sentence stays one edit.
        const keep = atom || run > Math.max(x - p - i, y - p - j);
        if (keep) emit(p + i, p + j);
        i -= run;
        j -= run;
        if (keep) {
          x = p + i;
          y = p + j;
        }
      } else if (lcs[i - 1]![j]! >= lcs[i]![j - 1]!) i--;
      else j--;
    }
  }
  emit(p, p);
  return ops;
}

// ---- LIS (which survivors can stay put) -----------------------------------------------

/** Indices (into `seq`) of one longest strictly increasing subsequence. */
function lis(seq: number[]): Set<number> {
  const tails: number[] = []; // index into seq of the smallest tail per length
  const prev: number[] = new Array(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tails[mid]!]! < seq[i]!) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1]!;
    tails[lo] = i;
  }
  const out = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1]! : -1; i >= 0; i = prev[i]!) out.add(i);
  return out;
}

// ---- store diff -------------------------------------------------------------------------

/**
 * Wire ops that turn `prev` into `next`. O(records) identity/field compares;
 * fine for documents in the thousands of blocks (measured against the core's
 * own O(n) commit copy). Place containers before their children and move
 * survivors out before removing parents or converting them to leaves.
 */
export function diffStores(prev: Store, next: Store): WireOp[] {
  if (prev === next) return [];
  let old = prev.records;
  const cur = next.records;
  const added = new Set<string>();
  const deleted = new Set<string>();
  const ops: WireOp[] = [];
  // Rows and cells cannot move outside their containers or change type inside them.
  const tablePart = (type: string) => type === "tableRow" || type === "tableCell";
  for (const [id, rec] of cur) {
    const was = old.get(id);
    if (!was || was.type === rec.type || !(tablePart(was.type) || tablePart(rec.type))) continue;
    ops.push({ type: "removeBlock", id });
    if (old === prev.records) old = new Map(old);
    for (const child of collectSubtreeIds(prev, id)) old.delete(child);
  }
  for (const id of cur.keys()) if (!old.has(id)) added.add(id);
  for (const id of old.keys()) if (!cur.has(id)) deleted.add(id);

  /** Plain text goes in before the type: code takes no marks or mentions, so nothing is
   * left for the conversion to rewrite. Rich text goes in after it, once the block can hold it. */
  function retype(was: BlockRecord, rec: BlockRecord): void {
    const content = rec.content === undefined ? [] : diffContent(rec.id, was.content, rec.content);
    const type: WireOp = { type: "setType", id: rec.id, blockType: rec.type, props: rec.props };
    const plainFirst = was.content !== undefined && rec.content?.every((i) => i.type === "text" && !(i as TextInline).marks?.length);
    ops.push(...(plainFirst ? [...content, type] : [type, ...content]));
  }

  const splitTables = new Set<string>();
  function payload(id: string): Block {
    const rec = cur.get(id)!;
    const block: Block = { id: rec.id, type: rec.type, props: rec.props };
    if (rec.content !== undefined) block.content = rec.content;
    // Insert incomplete tables row by row so normalization cannot pad a moved cell.
    if (rec.type === "table" && rec.childIds.some((row) => !added.has(row) || cur.get(row)!.childIds.some((cell) => !added.has(cell)))) {
      splitTables.add(id);
      return block;
    }
    const kids = rec.childIds.filter((c) => added.has(c));
    if (kids.length) block.children = kids.map(payload);
    return block;
  }

  // sibling position of every survivor in the OLD tree, built once per parent
  const oldIndexCache = new Map<string | null, Map<string, number>>();
  function oldIndexIn(parentId: string | null, id: string): number {
    let m = oldIndexCache.get(parentId);
    if (!m) {
      m = new Map();
      (parentId === null ? prev.rootIds : (old.get(parentId)?.childIds ?? [])).forEach((c, i) => m!.set(c, i));
      oldIndexCache.set(parentId, m);
    }
    return m.get(id) ?? -1;
  }

  function visit(parentId: string | null, parentAdded: boolean): void {
    const children = parentId === null ? next.rootIds : cur.get(parentId)!.childIds;
    // survivors that already sit in this parent and keep their relative order
    // need no op; the rest are moved right after their new predecessor
    const candidates: { child: string; idx: number }[] = [];
    if (!parentAdded) {
      for (const c of children) {
        if (!old.has(c) || old.get(c)!.parentId !== parentId) continue;
        candidates.push({ child: c, idx: oldIndexIn(parentId, c) });
      }
    }
    const stableIdx = lis(candidates.map((c) => c.idx));
    const stable = new Set<string>();
    candidates.forEach((c, i) => stableIdx.has(i) && stable.add(c.child));

    children.forEach((c, i) => {
      const after = i > 0 ? children[i - 1]! : null;
      const before = i + 1 < children.length ? children[i + 1]! : null;
      if (added.has(c)) {
        if (!parentAdded) ops.push({ type: "insertBlock", parentId, after, before, block: payload(c) });
      } else if (!stable.has(c)) {
        ops.push({ type: "moveBlock", id: c, newParentId: parentId, after, before });
      }
      const was = old.get(c);
      const rec = cur.get(c)!;
      if (was && was.type !== rec.type && rec.childIds.length) {
        if (rec.content === undefined && was.content?.length) {
          ops.push({ type: "replaceContent", id: c, from: 0, to: contentLength(was.content), inlines: [] });
        }
        retype(was, rec);
      }
      visit(c, added.has(c) && !splitTables.has(c));
    });
  }
  visit(null, false);

  for (const id of deleted) {
    const pid = old.get(id)!.parentId;
    if (pid === null || !deleted.has(pid)) ops.push({ type: "removeBlock", id });
  }

  // updates to survivors
  for (const [id, rec] of cur) {
    const was = old.get(id);
    if (!was || rec === was) continue;
    if (rec.type !== was.type) {
      if (rec.childIds.length) continue; // done where it was placed
      // A void cannot inherit text.
      if (rec.content === undefined) ops.push({ type: "replaceBlock", id, block: payload(id) });
      else retype(was, rec);
      continue;
    }
    if (!deepEqual(rec.props, was.props)) {
      const patch: Record<string, Json> = {};
      const unset: string[] = [];
      for (const k of Object.keys(rec.props)) if (!deepEqual(rec.props[k], was.props[k])) patch[k] = rec.props[k]!;
      for (const k of Object.keys(was.props)) if (!(k in rec.props)) unset.push(k);
      ops.push({ type: "setProps", id, patch, ...(unset.length ? { unset } : {}) });
    }
    ops.push(...diffContent(id, was.content, rec.content));
  }
  return ops;
}

// ---- applying wire ops ---------------------------------------------------------------------

function siblingsOf(store: Store, parentId: string | null): readonly string[] {
  return parentId === null ? store.rootIds : (store.records.get(parentId)?.childIds ?? []);
}

/** Anchor -> numeric index in the receiver's CURRENT sibling list. */
function resolveIndex(store: Store, parentId: string | null, after: string | null, before: string | null, excludeId?: string): number {
  const list = siblingsOf(store, parentId).filter((s) => s !== excludeId);
  if (after === null) return 0;
  const i = list.indexOf(after);
  if (i >= 0) return i + 1;
  const j = before ? list.indexOf(before) : -1;
  return j >= 0 ? j : list.length;
}

/** Wire op -> core Op against `store`, or null when it must be skipped
 * (an insert of a block that already exists: a duplicate delivery or a lost
 * race). A nested block that exists elsewhere is left out by the core op. */
export function resolveWireOp(store: Store, op: WireOp): Op | null {
  switch (op.type) {
    case "insertBlock": {
      if (store.records.has(op.block.id)) return null;
      return { type: "insertBlock", parentId: op.parentId, index: resolveIndex(store, op.parentId, op.after, op.before), block: op.block };
    }
    case "moveBlock":
      return { type: "moveBlock", id: op.id, newParentId: op.newParentId, index: resolveIndex(store, op.newParentId, op.after, op.before, op.id) };
    case "setProps": {
      const patch: Record<string, Json | undefined> = { ...op.patch };
      for (const k of op.unset ?? []) patch[k] = undefined;
      return { type: "setProps", id: op.id, patch };
    }
    default:
      return op;
  }
}

/** Applies wire ops in order, skipping the unresolvable ones. */
export function applyWireOps(store: Store, ops: readonly WireOp[], registry: Registry): { store: Store; changedIds: Set<string>; resolved: Op[] } {
  let cur = store;
  const changedIds = new Set<string>();
  const resolved: Op[] = [];
  for (const wire of ops) {
    const op = resolveWireOp(cur, wire);
    if (!op) continue;
    const r = applyOp(cur, op, registry);
    cur = r.store;
    for (const id of r.changedIds) changedIds.add(id);
    resolved.push(op);
  }
  return { store: cur, changedIds, resolved };
}
