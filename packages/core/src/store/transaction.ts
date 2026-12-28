// editor.update(fn)-style transactions: `createTransaction(state, registry)`
// returns a chainable builder; each call applies one Op (or an edit helper's
// Op[]) against the transaction's own running Store, then `.commit()` returns
// the final EditorState + the union of every op's changedIds + the full
// inverse (in undo order).
// Types live in transaction/types.ts and resolveMoveTarget in transaction/move-target.ts;
// both are re-exported below so importers keep the same path.

import { newId } from "../model/id.js";
import { isVoidBlockSpec } from "../model/schema.js";
import type { Registry } from "../model/schema.js";
import type { Block, MentionInline } from "../model/types.js";
import {
  buildDeleteRangeOps,
  buildIndentOps,
  buildInsertFragmentOps,
  buildInsertTextOps,
  buildMergeBackwardOps,
  buildOutdentOps,
  buildSetBlockTypeOps,
  buildSplitBlockOps,
  buildToggleMarkOps,
} from "./edits.js";
import { applyOp } from "./ops.js";
import { contentLength, orderPoints, siblingsOf } from "./store.js";
import { withResolvedMentionLabels } from "../view/mention-display.js";
import {
  buildAddColumnOps,
  buildAddRowOps,
  buildDeleteColumnOps,
  buildDeleteRowOps,
  buildDeleteTableOps,
  buildCellBackgroundOps,
  buildColumnWidthOps,
  buildResetColumnWidthsOps,
  buildMergeCellsOps,
  buildMoveColumnOps,
  buildMoveRowOps,
  buildSplitCellOps,
  buildTableBlock,
  buildTablePasteOps,
  buildToggleHeaderRowOps,
  cellGridPosition,
  tableFragmentGrid,
  rowHeightsOf,
} from "./table.js";
import type { TableOpResult } from "./table.js";
import type { EditorState, Op, Point, Store } from "./types.js";
import type { Transaction } from "./transaction/types.js";
import { resolveMoveTarget } from "./transaction/move-target.js";

export * from "./transaction/types.js";
export { resolveMoveTarget } from "./transaction/move-target.js";

export function createTransaction(state: EditorState, registry: Registry): Transaction {
  let store: Store = state.store;
  let selection = state.selection;
  let preserveOnRepair = false;
  const changedIds = new Set<string>();
  const inverseOps: Op[] = [];

  function apply(op: Op): void {
    const result = applyOp(store, op, registry);
    store = result.store;
    for (const id of result.changedIds) changedIds.add(id);
    inverseOps.unshift(result.inverse);
  }
  function applyAll(ops: Op[]): void {
    for (const op of ops) apply(op);
  }

  /** Shared by every add/delete row|column|table method: a null `result`
   * means `cellId`/`tableId` didn't resolve (no-op); otherwise applies the
   * builder's ops and adopts its own resulting selection. */
  function runTableOp(result: TableOpResult | null): Transaction {
    if (!result) return tx;
    applyAll(result.ops);
    selection = result.selection;
    return tx;
  }

  const tx: Transaction = {
    insertBlock(parentId, index, block) {
      apply({ type: "insertBlock", parentId, index, block });
      return tx;
    },
    removeBlock(id) {
      apply({ type: "removeBlock", id });
      return tx;
    },
    moveBlock(id, newParentId, index) {
      apply({ type: "moveBlock", id, newParentId, index });
      return tx;
    },
    moveBlockTo(id, target) {
      const resolved = resolveMoveTarget(store, registry, id, target);
      if (!resolved) return tx; // invalid drop (self/descendant/schema) -- silent no-op
      apply({ type: "moveBlock", id, newParentId: resolved.parentId, index: resolved.index });
      return tx;
    },
    setProps(id, patch) {
      apply({ type: "setProps", id, patch });
      return tx;
    },
    setType(id, blockType, props) {
      apply({ type: "setType", id, blockType, props });
      return tx;
    },
    replaceBlock(id, block) {
      apply({ type: "replaceBlock", id, block });
      return tx;
    },
    replaceContent(id, from, to, inlines) {
      apply({ type: "replaceContent", id, from, to, inlines });
      return tx;
    },
    setMark(id, from, to, mark, add) {
      apply({ type: "setMark", id, from, to, mark, add });
      return tx;
    },
    insertText(point, text, marks) {
      applyAll(buildInsertTextOps(point, text, marks));
      return tx;
    },
    deleteRange(sel) {
      applyAll(buildDeleteRangeOps(store, sel, registry));
      return tx;
    },
    splitBlock(point, opts) {
      const ops = buildSplitBlockOps(store, point, opts);
      applyAll(ops);
      if (opts?.select && ops[0]?.type === "insertBlock" && store.records.has(ops[0].block.id)) {
        const caret = point.offset === 0 ? point : { blockId: ops[0].block.id, offset: 0 };
        selection = { type: "text", anchor: caret, focus: caret };
      }
      return tx;
    },
    mergeBackward(blockId) {
      applyAll(buildMergeBackwardOps(store, blockId, registry));
      return tx;
    },
    indent(id) {
      applyAll(buildIndentOps(store, id, registry));
      return tx;
    },
    outdent(id) {
      applyAll(buildOutdentOps(store, id, registry));
      return tx;
    },
    toggleMark(sel, markType, attrs) {
      applyAll(buildToggleMarkOps(store, sel, markType, attrs, registry));
      return tx;
    },
    setBlockType(ids, blockType, props) {
      // code spells mentions out as text, so write what each one shows: a name the user may not see stays hidden
      if (registry.blocks.get(blockType)?.content === "code") {
        for (const id of ids) {
          const content = store.records.get(id)?.content;
          if (!content?.some((inl) => inl.type === "mention")) continue;
          const shown = withResolvedMentionLabels({ version: 1, blocks: [{ id, type: "paragraph", props: {}, content }] }).blocks[0]!.content!;
          if (shown.some((inl, i) => inl.type === "mention" && (inl as MentionInline).attrs.label !== (content[i] as MentionInline).attrs.label)) apply({ type: "replaceContent", id, from: 0, to: contentLength(content), inlines: shown });
        }
      }
      applyAll(buildSetBlockTypeOps(ids, blockType, props));
      return tx;
    },
    pasteFragment(sel, fragment) {
      // a copied table pastes cell-by-cell starting at the anchor,
      // growing the target table as needed -- both for a cells rectangle
      // (paste starts at its own anchor corner) and a caret sitting inside a
      // single cell (paste starts there). Anything else keeps the earlier
      // behavior below (a cells target just clears; any other single/multi
      // block fragment merges via buildInsertFragmentOps).
      // A table-shaped copy round-tripped through the jul-editor-json clipboard
      // format (decodeClipboard -> fromJSON -> normalizeDoc) always gets a
      // SYNTHETIC empty trailing paragraph appended -- table has no cursor
      // slot of its own, so normalizeDoc's "doc must not end in a block a
      // caret can't land in" repair fires on the fragment exactly like it
      // would on a real document. `fragment.length === 1` alone would miss
      // every real-world jul-editor-json table paste; tolerate that ONE specific
      // trailing artifact (never a second real block) instead.
      const isSyntheticTrailingParagraph = (b?: Block) => b?.type === "paragraph" && (b.content ?? []).length === 0 && !b.children?.length;
      const only =
        fragment.length === 1 ? fragment[0] : fragment.length === 2 && isSyntheticTrailingParagraph(fragment[1]) ? fragment[0] : undefined;
      if (only?.type === "table") {
        if (sel.type === "cells") {
          const anchorRow = Math.min(sel.anchor[0], sel.focus[0]);
          const anchorCol = Math.min(sel.anchor[1], sel.focus[1]);
          const result = buildTablePasteOps(store, registry, sel.tableId, anchorRow, anchorCol, tableFragmentGrid(registry, only), rowHeightsOf(only));
          applyAll(result.ops);
          selection = result.selection;
          return tx;
        }
        if (sel.type === "text" && sel.anchor.blockId === sel.focus.blockId && store.records.get(sel.anchor.blockId)?.type === "tableCell") {
          const pos = cellGridPosition(store, registry, sel.anchor.blockId);
          if (pos) {
            const result = buildTablePasteOps(store, registry, pos.tableId, pos.row, pos.col, tableFragmentGrid(registry, only), rowHeightsOf(only));
            applyAll(result.ops);
            selection = result.selection;
            return tx;
          }
        }
      }
      if (sel.type === "cells") {
        // Table-shaped paste is handled above -- anything else just clears
        // the selected cells, same as an ordinary delete there.
        applyAll(buildDeleteRangeOps(store, sel, registry));
        return tx;
      }
      if (sel.type === "block") {
        const first = sel.ids[0];
        if (!first) return tx;
        const { parentId, index } = siblingsOf(store, first);
        applyAll(buildDeleteRangeOps(store, sel, registry));
        applyAll(fragment.map((block, i): Op => ({ type: "insertBlock", parentId, index: index + i, block })));
        selection = fragment.length > 0 ? { type: "block", ids: fragment.map((b) => b.id) } : null;
        return tx;
      }
      const collapsed = sel.anchor.blockId === sel.focus.blockId && sel.anchor.offset === sel.focus.offset;
      let point: Point = sel.anchor;
      if (!collapsed) {
        point = orderPoints(store, sel.anchor, sel.focus)[0];
        applyAll(buildDeleteRangeOps(store, sel, registry));
      }
      const { ops, caret } = buildInsertFragmentOps(store, registry, point, fragment);
      applyAll(ops);
      selection = { type: "text", anchor: caret, focus: caret };
      return tx;
    },
    insertTable(parentId, index, rows, cols, opts) {
      const block = buildTableBlock(rows, cols, opts);
      apply({ type: "insertBlock", parentId, index, block });
      const firstCellId = block.children![0]!.children![0]!.id;
      const caret: Point = { blockId: firstCellId, offset: 0 };
      selection = { type: "text", anchor: caret, focus: caret };
      return tx;
    },
    addRowBefore(cellId) {
      return runTableOp(buildAddRowOps(store, registry, cellId, true));
    },
    addRowAfter(cellId) {
      return runTableOp(buildAddRowOps(store, registry, cellId, false));
    },
    addColumnBefore(cellId) {
      return runTableOp(buildAddColumnOps(store, registry, cellId, true));
    },
    addColumnAfter(cellId) {
      return runTableOp(buildAddColumnOps(store, registry, cellId, false));
    },
    deleteRow(cellId) {
      return runTableOp(buildDeleteRowOps(store, registry, cellId));
    },
    deleteColumn(cellId) {
      return runTableOp(buildDeleteColumnOps(store, registry, cellId));
    },
    deleteTable(tableId) {
      return runTableOp(buildDeleteTableOps(store, registry, tableId));
    },
    toggleHeaderRow(tableId) {
      applyAll(buildToggleHeaderRowOps(store, registry, tableId));
      return tx;
    },
    mergeCells(tableId, r1, c1, r2, c2) {
      return runTableOp(buildMergeCellsOps(store, registry, tableId, r1, c1, r2, c2));
    },
    setCellBackground(tableId, r1, c1, r2, c2, color) {
      return runTableOp(buildCellBackgroundOps(store, registry, tableId, r1, c1, r2, c2, color));
    },
    setColumnWidth(tableId, col, px) {
      return runTableOp(buildColumnWidthOps(store, registry, tableId, col, px));
    },
    resetColumnWidths(tableId) {
      return runTableOp(buildResetColumnWidthsOps(store, registry, tableId));
    },
    splitCell(cellId) {
      return runTableOp(buildSplitCellOps(store, registry, cellId));
    },
    moveRow(tableId, from, to) {
      return runTableOp(buildMoveRowOps(store, registry, tableId, from, to));
    },
    moveColumn(tableId, from, to) {
      return runTableOp(buildMoveColumnOps(store, registry, tableId, from, to));
    },
    setSelection(sel, opts) {
      selection = sel;
      preserveOnRepair = opts?.preserveOnRepair ?? false;
      return tx;
    },
    commit() {
      // a transaction must never leave the doc with no cursor slot at all
      // -- zero root blocks, or a root ending in a true void (content:'none'
      // AND children:'none', e.g. divider/image -- model/schema.ts's own
      // isVoidBlockSpec) -- Backspace on a full-doc block selection,
      // deleteTable, and cut can all reach either state. Repairs it IN THIS
      // SAME transaction/undo-step (never a second one) by appending an empty
      // paragraph and landing the caret there. Deliberately narrower than
      // model/canonical.ts's normalizeDoc load-time invariant (which also
      // repairs a doc ending in a container-only block like table): unlike a
      // fresh load, a mid-edit transaction (e.g. `insertTable` placing a
      // table as the doc's current last block) may still add more content
      // right after in a following step, so only a genuinely dead end (no
      // blocks, or a void with no content/children slot of its own at all)
      // is forced open here.
      const lastId = store.rootIds[store.rootIds.length - 1];
      const lastSpec = lastId ? registry.blocks.get(store.records.get(lastId)?.type ?? "") : undefined;
      const noCursorSlot = store.rootIds.length === 0 || isVoidBlockSpec(lastSpec);
      if (noCursorSlot) {
        const trailing: Block = { id: newId(), type: "paragraph", props: {}, content: [] };
        apply({ type: "insertBlock", parentId: null, index: store.rootIds.length, block: trailing });
        if (!preserveOnRepair && !(selection?.type === "block" && selection.ids.length && selection.ids.every((id) => store.records.has(id))))
          selection = { type: "text", anchor: { blockId: trailing.id, offset: 0 }, focus: { blockId: trailing.id, offset: 0 } };
      }
      return { state: { store, selection }, changedIds, inverseOps };
    },
  };
  return tx;
}
