import type { Registry } from "../../model/schema.js";
import type { Inline } from "../../model/types.js";
import { ancestorChain, canAdmit, contentLength, nearestIsolatingAncestor, orderPoints, siblingsOf, sliceContent } from "../store.js";
import type { Op, Selection, Store } from "../types.js";
import { cellSelectionIds } from "./marks.js";
import { moveBlockOp, removeBlockOp, replaceContentOp } from "./ops.js";

// ---- deleteRange -----

// Deletes from the very START of `id`'s subtree THROUGH to (path, offset)
// inside it. `path` is the chain from a child of `id` down to the leaf target
// (empty when `id` itself IS the leaf). Siblings before the branch at every
// level are removed; `id`'s own content (which precedes all of its children)
// is removed too, since the target is one of its descendants.
function emitDeleteFromStart(store: Store, id: string, path: string[], offset: number, ops: Op[]): void {
  const rec = store.records.get(id);
  if (!rec) return;
  if (path.length === 0) {
    if (offset > 0) ops.push(replaceContentOp(id, 0, offset, []));
    return;
  }
  const idx = rec.childIds.indexOf(path[0]!);
  for (let i = 0; i < idx; i++) ops.push(removeBlockOp(rec.childIds[i]!));
  if ((rec.content ?? []).length > 0) ops.push(replaceContentOp(id, 0, contentLength(rec.content), []));
  emitDeleteFromStart(store, path[0]!, path.slice(1), offset, ops);
}

// Symmetric: deletes FROM (path, offset) inside `id`'s subtree THROUGH to the
// end of it. Siblings after the branch at every level are removed; `id`'s own
// content is left untouched (it precedes the target, so it's kept as-is).
function emitDeleteToEnd(store: Store, id: string, path: string[], offset: number, ops: Op[]): void {
  const rec = store.records.get(id);
  if (!rec) return;
  if (path.length === 0) {
    const len = contentLength(rec.content);
    if (offset < len) ops.push(replaceContentOp(id, offset, len, []));
    for (const childId of rec.childIds) ops.push(removeBlockOp(childId));
    return;
  }
  const idx = rec.childIds.indexOf(path[0]!);
  emitDeleteToEnd(store, path[0]!, path.slice(1), offset, ops);
  for (let i = idx + 1; i < rec.childIds.length; i++) ops.push(removeBlockOp(rec.childIds[i]!));
}

// grid-aware (tableGrid), not raw childIds indices -- the selection's
// (row, col) rectangle is in GRID coordinates, so clearing must resolve
// through the same grid a merged cell's covered positions are marked with
// (cellsSelectionIds/the table keymap), or it clears the wrong neighbor.
function buildCellsClearOps(store: Store, registry: Registry, selection: Extract<Selection, { type: "cells" }>): Op[] {
  const ops: Op[] = [];
  for (const id of cellSelectionIds(store, registry, selection)) {
    const cell = store.records.get(id);
    if (cell && (cell.content ?? []).length > 0) ops.push(replaceContentOp(cell.id, 0, contentLength(cell.content), []));
  }
  return ops;
}

/** Deletes a selection. `text` selections spanning more than one block merge
 * the anchor block's head with the focus block's tail (its own children are
 * discarded as "intermediate", the focus block's children are appended) --
 * unless the range crosses an `isolating` boundary (e.g. two different table
 * cells), in which case only each endpoint's own content is cleared and
 * nothing is merged or removed. */
export function buildDeleteRangeOps(store: Store, selection: Selection, registry: Registry): Op[] {
  if (selection.type === "block") return selection.ids.map(removeBlockOp);
  if (selection.type === "cells") return buildCellsClearOps(store, registry, selection);

  const [start, end] = orderPoints(store, selection.anchor, selection.focus);

  if (start.blockId === end.blockId) {
    const from = Math.min(start.offset, end.offset);
    const to = Math.max(start.offset, end.offset);
    return from === to ? [] : [replaceContentOp(start.blockId, from, to, [])];
  }

  const isoStart = nearestIsolatingAncestor(store, start.blockId, registry);
  const isoEnd = nearestIsolatingAncestor(store, end.blockId, registry);
  if (isoStart !== isoEnd) {
    const ops: Op[] = [];
    const startLen = contentLength(store.records.get(start.blockId)?.content);
    if (start.offset < startLen) ops.push(replaceContentOp(start.blockId, start.offset, startLen, []));
    if (end.offset > 0) ops.push(replaceContentOp(end.blockId, 0, end.offset, []));
    return ops;
  }

  const startChain = ancestorChain(store, start.blockId);
  const endChain = ancestorChain(store, end.blockId);
  let k = 0;
  while (k < startChain.length && k < endChain.length && startChain[k] === endChain[k]) k++;

  const ops: Op[] = [];

  if (k === startChain.length) {
    // start.blockId is itself an ancestor of end.blockId: its own content
    // precedes ALL of its descendants in pre-order, so it survives head-
    // truncated; children before the branch leading to end.blockId are
    // "intermediate" and dropped; children after are untouched.
    const startRec = store.records.get(start.blockId)!;
    const startLen = contentLength(startRec.content);
    if (start.offset < startLen) ops.push(replaceContentOp(start.blockId, start.offset, startLen, []));
    const restPath = endChain.slice(k);
    const branchIdx = startRec.childIds.indexOf(restPath[0]!);
    for (let i = 0; i < branchIdx; i++) ops.push(removeBlockOp(startRec.childIds[i]!));
    emitDeleteFromStart(store, restPath[0]!, restPath.slice(1), end.offset, ops);
    return ops;
  }

  // General case: start and end diverge at distinct siblings (aChild/bChild)
  // under a common parent (possibly root).
  const aChild = startChain[k]!;
  const bChild = endChain[k]!;
  const { siblings } = siblingsOf(store, aChild);
  const aIdx = siblings.indexOf(aChild);
  const bIdx = siblings.indexOf(bChild);

  emitDeleteToEnd(store, aChild, startChain.slice(k + 1), start.offset, ops); // trims start.blockId's own subtree down to its head, always ending with start.blockId content-truncated + childless
  for (const midId of siblings.slice(aIdx + 1, bIdx)) ops.push(removeBlockOp(midId)); // fully-intermediate top-level siblings

  const endRestPath = endChain.slice(k + 1);
  const bRec = store.records.get(bChild)!;
  let tailContent: Inline[];
  let tailChildIds: string[];
  if (endRestPath.length === 0) {
    tailContent = sliceContent(bRec.content ?? [], end.offset, contentLength(bRec.content));
    tailChildIds = bRec.childIds;
  } else {
    tailContent = [];
    const branchIdx = bRec.childIds.indexOf(endRestPath[0]!);
    tailChildIds = bRec.childIds.slice(branchIdx);
    emitDeleteFromStart(store, endRestPath[0]!, endRestPath.slice(1), end.offset, ops);
  }

  // Merge point is always start.blockId itself: emitDeleteToEnd guarantees it
  // ends up content-truncated to [0, start.offset) with zero children,
  // regardless of how deep aChild's kept branch runs to reach it.
  if (tailContent.length > 0) ops.push(replaceContentOp(start.blockId, start.offset, start.offset, tailContent));
  // the merge target (start.blockId) may not admit `tailChildIds` as its
  // own children at all -- merging a list item WITH children into a
  // preceding codeBlock/divider/any other children:'none' (or type-
  // restricted) block must not silently nest them there (invisible in the
  // DOM, dropped from every export). Re-home each refused child as a
  // FOLLOWING SIBLING of the merge target instead (same "lift" rule
  // normalizeDoc's own root-orphan repair uses).
  const targetRec = store.records.get(start.blockId)!;
  const targetSpec = registry.blocks.get(targetRec.type);
  const { parentId: targetParentId, index: targetIndex } = siblingsOf(store, start.blockId);
  let childIdx = 0; // emitDeleteToEnd already cleared start.blockId's own children
  let sibIdx = targetIndex + 1;
  for (const childId of tailChildIds) {
    const childType = store.records.get(childId)?.type ?? "";
    if (canAdmit(registry, childType, targetRec.type, targetSpec?.children ?? "none")) ops.push(moveBlockOp(childId, start.blockId, childIdx++));
    else ops.push(moveBlockOp(childId, targetParentId, sibIdx++));
  }
  ops.push(removeBlockOp(bChild));
  return ops;
}
