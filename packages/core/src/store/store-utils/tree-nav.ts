import { admit } from "../../model/canonical.js";
import type { ChildrenKind, Registry } from "../../model/schema.js";
import type { Point, Store } from "../types.js";

// ---- structure queries ------------------------------------------------------
export function siblingsOf(store: Store, id: string): { parentId: string | null; siblings: string[]; index: number } {
  const rec = store.records.get(id);
  const parentId = rec ? rec.parentId : null;
  const siblings = parentId === null ? store.rootIds : (store.records.get(parentId)?.childIds ?? []);
  return { parentId, siblings, index: siblings.indexOf(id) };
}

/** Ids from a root down to (and including) `id`. */
export function ancestorChain(store: Store, id: string): string[] {
  const chain: string[] = [];
  let cur: string | null = id;
  while (cur !== null) {
    chain.unshift(cur);
    cur = store.records.get(cur)?.parentId ?? null;
  }
  return chain;
}

/** -1 if `a` comes before `b` in document pre-order, 1 if after, 0 if equal
 * (including the "one is an ancestor of the other" case as before/after). */
export function comparePreOrder(store: Store, a: string, b: string): -1 | 0 | 1 {
  if (a === b) return 0;
  const chainA = ancestorChain(store, a);
  const chainB = ancestorChain(store, b);
  let i = 0;
  while (i < chainA.length && i < chainB.length && chainA[i] === chainB[i]) i++;
  if (i === chainA.length) return -1; // a is an ancestor of b
  if (i === chainB.length) return 1; // b is an ancestor of a
  const parentId = i === 0 ? null : chainA[i - 1]!;
  const siblings = parentId === null ? store.rootIds : store.records.get(parentId)!.childIds;
  return siblings.indexOf(chainA[i]!) < siblings.indexOf(chainB[i]!) ? -1 : 1;
}

/** Two points in document order: by block pre-order, then by offset within
 * the same block. Use this (not `comparePreOrder` alone, which returns 0 for
 * the same block) whenever a possibly-backward (right-to-left) text selection
 * must be turned into a `[start, end]` range. */
export function orderPoints(store: Store, a: Point, b: Point): [Point, Point] {
  const order = comparePreOrder(store, a.blockId, b.blockId);
  if (order < 0) return [a, b];
  if (order > 0) return [b, a];
  return a.offset <= b.offset ? [a, b] : [b, a];
}

/** The nearest block (starting at `id` itself) whose spec has `isolating:
 * true`, or null. Merges/splits/indents may not cross this boundary. */
export function nearestIsolatingAncestor(store: Store, id: string, registry: Registry): string | null {
  let cur: string | null = id;
  while (cur !== null) {
    const rec = store.records.get(cur);
    if (!rec) return null;
    if (registry.blocks.get(rec.type)?.isolating) return cur;
    cur = rec.parentId;
  }
  return null;
}

/** The previous block in document pre-order (a sibling's deepest last
 * descendant, or the parent, or null if `id` is the very first block). */
export function prevBlockInPreOrder(store: Store, id: string): string | null {
  const { parentId, siblings, index } = siblingsOf(store, id);
  if (index <= 0) return parentId;
  let cur = siblings[index - 1]!;
  for (;;) {
    const rec = store.records.get(cur)!;
    if (rec.childIds.length === 0) return cur;
    cur = rec.childIds[rec.childIds.length - 1]!;
  }
}

/** The next block in document pre-order (first child, else next sibling,
 * else the nearest ancestor's next sibling), or null if `id` is the last. */
export function nextBlockInPreOrder(store: Store, id: string): string | null {
  const rec = store.records.get(id);
  if (rec && rec.childIds.length) return rec.childIds[0]!;
  let cur: string | null = id;
  while (cur !== null) {
    const { parentId, siblings, index } = siblingsOf(store, cur);
    if (index + 1 < siblings.length) return siblings[index + 1]!;
    cur = parentId;
  }
  return null;
}

/** The contiguous run of top-level (shared-parent) sibling ids spanning from
 * `aId`'s branch down to `bId`'s branch -- i.e. "which blocks does a range from
 * aId to bId touch, at the level where their ancestor chains diverge" (same
 * divergence-point logic as edits.ts's buildDeleteRangeOps). Order-independent
 * (aId/bId may be given in either document order). Used to promote a text
 * selection to a `block` selection (Esc) and to extend one (Shift+Arrow). */
export function spannedTopBlocks(store: Store, aId: string, bId: string): string[] {
  if (aId === bId) return [aId];
  const chainA = ancestorChain(store, aId);
  const chainB = ancestorChain(store, bId);
  let k = 0;
  while (k < chainA.length && k < chainB.length && chainA[k] === chainB[k]) k++;
  if (k >= chainA.length) return [aId]; // aId is an ancestor of bId
  if (k >= chainB.length) return [bId]; // bId is an ancestor of aId
  const aChild = chainA[k]!;
  const bChild = chainB[k]!;
  const { siblings } = siblingsOf(store, aChild);
  const i = siblings.indexOf(aChild);
  const j = siblings.indexOf(bChild);
  const [lo, hi] = i <= j ? [i, j] : [j, i];
  return siblings.slice(lo, hi + 1);
}

export function containerInfo(store: Store, parentId: string | null, registry: Registry): { type: string | null; children: ChildrenKind } {
  if (parentId === null) return { type: null, children: "any" };
  const rec = store.records.get(parentId)!;
  return { type: rec.type, children: registry.blocks.get(rec.type)?.children ?? "none" };
}

export function canAdmit(registry: Registry, childType: string, containerType: string | null, containerChildren: ChildrenKind): boolean {
  return admit(childType, registry.blocks.get(childType), containerType, containerChildren);
}
