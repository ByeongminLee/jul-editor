import { newId } from "../../model/id.js";
import type { Registry } from "../../model/schema.js";
import type { Block } from "../../model/types.js";
import { canAdmit, contentLength, prevBlockInPreOrder, siblingsOf, sliceContent } from "../store.js";
import type { Op, Point, Store } from "../types.js";
import { buildDeleteRangeOps } from "./delete-range.js";
import { moveBlockOp, removeBlockOp, replaceContentOp } from "./ops.js";
import { splitProps } from "./shared.js";

// ---- splitBlock -------------------------

/** offset 0: inserts a new empty block BEFORE, original keeps its id and
 * children. Otherwise: front keeps the original id, back gets a new id and
 * takes the original's children. The new block never inherits per-item
 * state (`checked`, see splitProps). `opts.type` gives the BACK block (the
 * one created after the caret, offset > 0 only) a different type with
 * default props -- e.g. Enter at the end of a heading starts a paragraph. */
export function buildSplitBlockOps(store: Store, point: Point, opts: { type?: string } = {}): Op[] {
  const rec = store.records.get(point.blockId);
  if (!rec) return [];
  const { parentId, index } = siblingsOf(store, point.blockId);

  if (point.offset === 0) {
    const newBlock: Block = { id: newId(), type: rec.type, props: splitProps(rec.props), content: [] };
    return [{ type: "insertBlock", parentId, index, block: newBlock }];
  }

  const len = contentLength(rec.content);
  const backId = newId();
  const backType = opts.type ?? rec.type;
  const backProps = backType === rec.type ? splitProps(rec.props) : {};
  const ops: Op[] = [{ type: "insertBlock", parentId, index: index + 1, block: { id: backId, type: backType, props: backProps, content: [] } }];
  let i = 0;
  if (rec.type !== "toggle" || rec.props.open === true) {
    for (const childId of rec.childIds) ops.push(moveBlockOp(childId, backId, i++));
  }
  if (point.offset < len) ops.push(replaceContentOp(backId, 0, 0, sliceContent(rec.content ?? [], point.offset, len)));
  ops.push(replaceContentOp(point.blockId, point.offset, len, []));
  return ops;
}

// ---- mergeBackward (front id survives, focus's children appended) ----------

export function buildMergeBackwardOps(store: Store, blockId: string, registry: Registry): Op[] {
  const prevId = prevBlockInPreOrder(store, blockId);
  if (!prevId) return [];
  // When `blockId` is its own parent's FIRST child, prevBlockInPreOrder
  // returns that parent (siblingsOf's index<=0 branch) -- "merge backward"
  // then means "merge UP into the parent", not "delete a range spanning
  // parent-content..child-start". buildDeleteRangeOps's ancestor-is-start
  // branch (start===prevId, end===blockId, offset range width 0) would trim
  // nothing and leave `blockId` a separate (merely content-untouched) block,
  // since that branch's job is "truncate + keep the descendant", not "merge
  // the descendant's content into the ancestor and remove it". Build the
  // actual merge directly for this case instead.
  const { parentId } = siblingsOf(store, blockId);
  // Only a parent with an actual inline content slot is a valid merge target
  // (a nested list item merging up into its own parent list item, matching
  // Notion) -- a tableCell whose prevBlockInPreOrder resolves to its own
  // parent tableRow ("first cell of a row") must NOT take this branch:
  // tableRow has content:'none', so merging "into" it would silently store
  // content on a block that can never render it, then remove the cell
  // entirely (data loss). Falls through to the general buildDeleteRangeOps
  // call below instead, which already refuses to cross an isolating boundary
  // (tableRow is isolating too) and correctly no-ops.
  if (parentId === prevId && registry.blocks.get(store.records.get(prevId)?.type ?? "")?.content === "inline") {
    const rec = store.records.get(blockId);
    const prevRec = store.records.get(prevId);
    if (!rec || !prevRec) return [];
    const ops: Op[] = [];
    const prevLen = contentLength(prevRec.content);
    const content = rec.content ?? [];
    if (content.length > 0) ops.push(replaceContentOp(prevId, prevLen, prevLen, content));
    // `prevId` (content:'inline') might still have children:'none' (e.g.
    // a tableCell) -- never nest `rec`'s own children there; lift a refused
    // one to a following sibling of `prevId` instead.
    const prevSpec = registry.blocks.get(prevRec.type);
    const { parentId: prevParentId, index: prevIndex } = siblingsOf(store, prevId);
    let childIdx = prevRec.childIds.length;
    let sibIdx = prevIndex + 1;
    for (const childId of rec.childIds) {
      const childType = store.records.get(childId)?.type ?? "";
      if (canAdmit(registry, childType, prevRec.type, prevSpec?.children ?? "none")) ops.push(moveBlockOp(childId, prevId, childIdx++));
      else ops.push(moveBlockOp(childId, prevParentId, sibIdx++));
    }
    ops.push(removeBlockOp(blockId));
    return ops;
  }
  const prevLen = contentLength(store.records.get(prevId)?.content);
  return buildDeleteRangeOps(store, { type: "text", anchor: { blockId: prevId, offset: prevLen }, focus: { blockId, offset: 0 } }, registry);
}
