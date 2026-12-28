import { CURRENT_VERSION } from "../../model/migrate.js";
import type { Registry } from "../../model/schema.js";
import type { Block, Doc } from "../../model/types.js";
import { tableGrid } from "../table.js";
import type { Selection, Store } from "../types.js";
import { contentLength, sliceContent } from "./content.js";
import { recordToBlock } from "./conversion.js";
import { ancestorChain, orderPoints, siblingsOf } from "./tree-nav.js";

// ---- copy/cut fragment extraction --------------------
// The read-side mirror of edits.ts's buildDeleteRangeOps: instead of emitting
// Ops that DELETE the selected range, this builds the Doc fragment that IS
// the selected range, for encodeClipboard to serialize. Every kept subtree
// reuses its original block id (safe: decodeClipboard's jul-editor-json path
// unconditionally reissues every id anyway, and the markdown/HTML paths
// never carry ids at all -- see clipboard/index.ts's decodeJulEditorJson comment).
/** A same-block or cross-block `text` selection's fragment (single- or
 * multi-block-topped, mirrors buildDeleteRangeOps' own divergence-point walk),
 * a `block` selection's own blocks verbatim, or a `cells` selection's
 * rectangular range wrapped back in a synthetic table/row shell. */
export function extractFragment(store: Store, selection: Selection, registry: Registry): Doc {
  if (selection.type === "block") {
    return { version: CURRENT_VERSION, blocks: selection.ids.filter((id) => store.records.has(id)).map((id) => recordToBlock(store, id)) };
  }
  if (selection.type === "cells") {
    return { version: CURRENT_VERSION, blocks: extractCellsFragment(store, registry, selection) };
  }

  const [start, end] = orderPoints(store, selection.anchor, selection.focus);

  if (start.blockId === end.blockId) {
    const rec = store.records.get(start.blockId);
    if (!rec) return { version: CURRENT_VERSION, blocks: [] };
    const from = Math.min(start.offset, end.offset);
    const to = Math.max(start.offset, end.offset);
    if (from === to) return { version: CURRENT_VERSION, blocks: [] };
    const content = sliceContent(rec.content ?? [], from, to);
    return { version: CURRENT_VERSION, blocks: content.length ? [{ id: rec.id, type: rec.type, props: rec.props, content }] : [] };
  }

  const startChain = ancestorChain(store, start.blockId);
  const endChain = ancestorChain(store, end.blockId);
  let k = 0;
  while (k < startChain.length && k < endChain.length && startChain[k] === endChain[k]) k++;

  if (k === startChain.length) {
    // start.blockId is itself an ancestor of end.blockId (mirrors
    // buildDeleteRangeOps' matching branch): its own content from
    // start.offset onward is kept, full siblings before the branch toward
    // end.blockId are kept, and the branch itself is recursively trimmed down
    // to end.offset.
    const startRec = store.records.get(start.blockId)!;
    const content = sliceContent(startRec.content ?? [], start.offset, contentLength(startRec.content));
    const restPath = endChain.slice(k);
    const branchIdx = startRec.childIds.indexOf(restPath[0]!);
    const before = startRec.childIds.slice(0, branchIdx).map((id) => recordToBlock(store, id));
    const branch = sliceSubtreeToEnd(store, restPath[0]!, restPath.slice(1), end.offset);
    const block: Block = { id: startRec.id, type: startRec.type, props: startRec.props };
    if (content.length) block.content = content;
    const children = [...before, branch];
    if (children.length) block.children = children;
    return { version: CURRENT_VERSION, blocks: [block] };
  }

  // General case: start/end diverge at distinct top-level (for this fragment)
  // siblings under a common parent (possibly root).
  const aChild = startChain[k]!;
  const bChild = endChain[k]!;
  const { siblings } = siblingsOf(store, aChild);
  const aIdx = siblings.indexOf(aChild);
  const bIdx = siblings.indexOf(bChild);

  const startBlock = sliceSubtreeFromStart(store, aChild, startChain.slice(k + 1), start.offset);
  const middle = siblings.slice(aIdx + 1, bIdx).map((id) => recordToBlock(store, id));
  const endBlock = sliceSubtreeToEnd(store, bChild, endChain.slice(k + 1), end.offset);
  return { version: CURRENT_VERSION, blocks: [startBlock, ...middle, endBlock] };
}

/** Keeps `id`'s subtree from (path, offset) THROUGH to its own end -- the
 * complement of edits.ts's emitDeleteFromStart (which deletes that same
 * span). `id`'s own content precedes every descendant in pre-order, so when
 * `path` is non-empty (the kept point is inside a deeper descendant) it's
 * entirely excluded here; likewise every child before `path[0]` is excluded
 * (they precede the kept point too), and every child after it is kept whole. */
function sliceSubtreeFromStart(store: Store, id: string, path: string[], offset: number): Block {
  const rec = store.records.get(id)!;
  if (path.length === 0) {
    const content = sliceContent(rec.content ?? [], offset, contentLength(rec.content));
    const block: Block = { id: rec.id, type: rec.type, props: rec.props };
    if (content.length) block.content = content;
    if (rec.childIds.length) block.children = rec.childIds.map((cid) => recordToBlock(store, cid));
    return block;
  }
  const idx = rec.childIds.indexOf(path[0]!);
  const childFrag = sliceSubtreeFromStart(store, path[0]!, path.slice(1), offset);
  const rest = rec.childIds.slice(idx + 1).map((cid) => recordToBlock(store, cid));
  return { id: rec.id, type: rec.type, props: rec.props, children: [childFrag, ...rest] };
}

/** Keeps `id`'s subtree from its own start THROUGH to (path, offset) -- the
 * complement of edits.ts's emitDeleteToEnd. `id`'s own content precedes every
 * descendant, so it's always kept whole here; children before `path[0]` are
 * kept whole (they precede the kept endpoint), the branch is recursed into,
 * and children after it are excluded entirely (they follow the endpoint). */
function sliceSubtreeToEnd(store: Store, id: string, path: string[], offset: number): Block {
  const rec = store.records.get(id)!;
  if (path.length === 0) {
    const content = sliceContent(rec.content ?? [], 0, offset);
    const block: Block = { id: rec.id, type: rec.type, props: rec.props };
    if (content.length) block.content = content;
    return block;
  }
  const idx = rec.childIds.indexOf(path[0]!);
  const before = rec.childIds.slice(0, idx).map((cid) => recordToBlock(store, cid));
  const childFrag = sliceSubtreeToEnd(store, path[0]!, path.slice(1), offset);
  const block: Block = { id: rec.id, type: rec.type, props: rec.props };
  if ((rec.content ?? []).length) block.content = rec.content;
  block.children = [...before, childFrag];
  return block;
}

// grid-aware (tableGrid), not raw childIds indices -- same rectangle
// coordinates buildCellsClearOps/cellsSelectionIds resolve, so copying a
// selection that starts or ends inside a merged cell's covered area extracts
// exactly the cells it visually covers. A spanning cell is only ever emitted
// at its own ANCHOR position (`g.isAnchor`), never at every row/col its span
// covers too -- emitting it more than once would duplicate its id across
// rows of the very fragment being built (recordToBlock returns the same id
// each time), which is exactly the kind of doc `opReplaceBlock`'s duplicate-id fix
// guards against on the WRITE side; here on the read side it's simplest to
// just never produce it in the first place.
function extractCellsFragment(store: Store, registry: Registry, selection: Extract<Selection, { type: "cells" }>): Block[] {
  const table = store.records.get(selection.tableId);
  if (!table) return [];
  const grid = tableGrid(store, registry, selection.tableId);
  const minR = Math.min(selection.anchor[0], selection.focus[0]);
  const maxR = Math.min(Math.max(selection.anchor[0], selection.focus[0]), grid.length - 1);
  const minC = Math.min(selection.anchor[1], selection.focus[1]);
  const maxC = Math.max(selection.anchor[1], selection.focus[1]);
  const rows: Block[] = [];
  for (let r = minR; r <= maxR; r++) {
    const rowId = table.childIds[r];
    const row = rowId ? store.records.get(rowId) : undefined;
    const gridRow = grid[r] ?? [];
    if (!row) continue;
    const cells: Block[] = [];
    for (let c = minC; c <= maxC && c < gridRow.length; c++) {
      const g = gridRow[c];
      if (!g || !g.isAnchor) continue;
      cells.push(recordToBlock(store, g.cellId));
    }
    // A row can legitimately have NO anchors of its own within the selected
    // columns (entirely covered by an earlier row's rowspan, e.g. copying a
    // merged cell's own full 2-row footprint) -- it still must be emitted
    // (even childless) so the fragment's own ROW COUNT matches what the
    // anchor's rowspan expects; dropping it would leave the anchor's rowspan
    // reaching past the fragment's own last row, which normalizeDoc's
    // span-aware padding (model/canonical.ts) then clamps back down as if it
    // were hostile input.
    rows.push({ id: row.id, type: "tableRow", props: row.props, children: cells });
  }
  return rows.length ? [{ id: table.id, type: "table", props: table.props, children: rows }] : [];
}
