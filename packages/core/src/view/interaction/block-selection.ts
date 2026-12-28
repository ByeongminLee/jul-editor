// Block and cells selection commands: Enter/Delete/type-replace on a selected block set, Shift+Arrow
// extension, arrow-off, Escape to block selection, Mod+A, and the container-leave rule used by Enter.
// Moved verbatim out of attachInteraction (view/interaction.ts).

import { newId } from "../../model/id.js";
import type { Registry } from "../../model/schema.js";
import type { Block } from "../../model/types.js";
import { canAdmit, containerInfo, contentLength, siblingsOf, spannedTopBlocks } from "../../store/store.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import type { EditorState, Point, Selection, Store } from "../../store/types.js";
import type { InteractionState } from "./state.js";

export interface BlockSelectionCtx {
  registry: Registry;
  getState: () => EditorState;
  runDispatch: (build: (tx: Transaction) => Transaction, typedChar?: string) => TransactionResult;
  state: InteractionState;
  admissibleUnits: (store: Store, ids: string[]) => string[] | null;
  visibleNeighbor: (store: Store, id: string, dir: 1 | -1) => string | null;
  isVoidBlock: (id: string) => boolean;
  markTyping: () => void;
}

export function createBlockSelectionHandlers(ctx: BlockSelectionCtx) {
  const { registry, getState, runDispatch, state, admissibleUnits, visibleNeighbor, isVoidBlock, markTyping } = ctx;

  /** Whether the empty block `id` is the LAST child of a text container
   * (a parent with its own inline content: callout, toggle, quote, list
   * item, a nested paragraph) and may legally sit right after that parent
   * -- onInsertParagraph's "Enter on an empty last line leaves the
   * container" rule. A column/table cell parent (content: none, or a
   * parent-restricted structure) never qualifies. */
  function canLeaveContainer(id: string): boolean {
    const store = getState().store;
    const rec = store.records.get(id);
    if (!rec || rec.parentId === null) return false;
    const parent = store.records.get(rec.parentId);
    if (!parent || parent.childIds[parent.childIds.length - 1] !== id) return false;
    const parentSpec = registry.blocks.get(parent.type);
    if (parentSpec?.content !== "inline" || parentSpec.parent) return false;
    const grand = containerInfo(store, parent.parentId, registry);
    return canAdmit(registry, rec.type, grand.type, grand.children);
  }

  function onEnterOnBlockSelection(sel: Extract<Selection, { type: "block" }>): void {
    const store = getState().store;
    const ids = admissibleUnits(store, sel.ids);
    if (!ids || ids.length === 0) return;
    const lastId = ids[ids.length - 1]!;
    const { parentId, index } = siblingsOf(store, lastId);
    const newBlock: Block = { id: newId(), type: "paragraph", props: {}, content: [] };
    const caret: Point = { blockId: newBlock.id, offset: 0 };
    runDispatch((tx) => tx.insertBlock(parentId, index + 1, newBlock).setSelection({ type: "text", anchor: caret, focus: caret }));
  }

  function onDeleteBlockSelection(sel: Extract<Selection, { type: "block" }>): void {
    const store = getState().store;
    const ids = admissibleUnits(store, sel.ids);
    if (!ids || ids.length === 0) return;
    const first = ids[0]!;
    const last = ids[ids.length - 1]!;
    const { siblings, index } = siblingsOf(store, first);
    const lastIndex = siblings.indexOf(last);
    const afterId = siblings[lastIndex + 1] ?? null;
    const beforeId = index > 0 ? siblings[index - 1]! : null;
    runDispatch((tx) => tx.deleteRange({ type: "block", ids }));
    // The transaction-level invariant guarantees the store never ends up
    // with zero blocks after this commits, but it may have inserted its OWN
    // trailing paragraph to make that true -- neither `afterId` nor
    // `beforeId` (computed from the PRE-delete sibling list) can know about
    // that new block, so fall back to whatever root block now exists before
    // giving up entirely.
    const store2 = getState().store;
    const targetId = afterId && store2.records.has(afterId) ? afterId : beforeId && store2.records.has(beforeId) ? beforeId : (store2.rootIds[0] ?? null);
    if (!targetId) {
      runDispatch((tx) => tx.setSelection(null));
      return;
    }
    const offset = targetId === beforeId ? contentLength(store2.records.get(targetId)?.content) : 0;
    const caret: Point = { blockId: targetId, offset };
    runDispatch((tx) => tx.setSelection({ type: "text", anchor: caret, focus: caret }));
  }

  function onTypeReplaceBlockSelection(sel: Extract<Selection, { type: "block" }>, char: string): void {
    const store = getState().store;
    const ids = admissibleUnits(store, sel.ids);
    if (!ids || ids.length === 0) return;
    const { parentId, index } = siblingsOf(store, ids[0]!);
    const newBlock: Block = { id: newId(), type: "paragraph", props: {}, content: [{ type: "text", text: char }] };
    const caret: Point = { blockId: newBlock.id, offset: char.length };
    // one user action, one undo step -- delete + insert in a single tx.
    markTyping();
    runDispatch((tx) => tx.deleteRange({ type: "block", ids }).insertBlock(parentId, index, newBlock).setSelection({ type: "text", anchor: caret, focus: caret }), char);
  }

  function extendBlockSelection(sel: Extract<Selection, { type: "block" }>, dir: 1 | -1): void {
    if (sel.ids.length === 0) return;
    const store = getState().store;
    const { siblings } = siblingsOf(store, sel.ids[0]!);
    if (!state.blockExtend || state.blockExtend.ids.length !== sel.ids.length || state.blockExtend.ids.some((id, i) => id !== sel.ids[i])) {
      state.blockExtend = { anchor: dir === 1 ? sel.ids[0]! : sel.ids[sel.ids.length - 1]!, focus: dir === 1 ? sel.ids[sel.ids.length - 1]! : sel.ids[0]!, ids: sel.ids };
    }
    const anchor = siblings.indexOf(state.blockExtend.anchor);
    const focus = siblings.indexOf(state.blockExtend.focus) + dir;
    if (anchor < 0 || focus < 0 || focus >= siblings.length) return;
    const ids = siblings.slice(Math.min(anchor, focus), Math.max(anchor, focus) + 1);
    state.blockExtend = { anchor: siblings[anchor]!, focus: siblings[focus]!, ids };
    runDispatch((tx) => tx.setSelection({ type: "block", ids }));
  }

  function moveOffBlockSelection(sel: Extract<Selection, { type: "block" }>, dir: 1 | -1): void {
    if (sel.ids.length === 0) return;
    const store = getState().store;
    const edgeId = dir === 1 ? sel.ids[sel.ids.length - 1]! : sel.ids[0]!;
    let targetId = visibleNeighbor(store, edgeId, dir);
    while (targetId) {
      const rec = store.records.get(targetId);
      if (!rec || registry.blocks.get(rec.type)?.content !== "none" || isVoidBlock(targetId)) break;
      targetId = visibleNeighbor(store, targetId, dir);
    }
    if (!targetId) return;
    if (isVoidBlock(targetId)) {
      runDispatch((tx) => tx.setSelection({ type: "block", ids: [targetId] }));
      return;
    }
    const offset = dir === 1 ? 0 : contentLength(store.records.get(targetId)?.content);
    const caret: Point = { blockId: targetId, offset };
    runDispatch((tx) => tx.setSelection({ type: "text", anchor: caret, focus: caret }));
  }

  function onEscape(sel: Extract<Selection, { type: "text" }>): void {
    const store = getState().store;
    const ids = spannedTopBlocks(store, sel.anchor.blockId, sel.focus.blockId);
    runDispatch((tx) => tx.setSelection({ type: "block", ids }));
  }

  function onModA(): void {
    const store = getState().store;
    const sel = getState().selection;
    if (sel?.type === "text" && sel.anchor.blockId === sel.focus.blockId) {
      const { blockId } = sel.anchor;
      const len = contentLength(store.records.get(blockId)?.content);
      const fullySelected = Math.min(sel.anchor.offset, sel.focus.offset) === 0 && Math.max(sel.anchor.offset, sel.focus.offset) === len;
      if (!fullySelected) {
        runDispatch((tx) => tx.setSelection({ type: "text", anchor: { blockId, offset: 0 }, focus: { blockId, offset: len } }));
        return;
      }
    }
    runDispatch((tx) => tx.setSelection({ type: "block", ids: [...store.rootIds] }));
  }

  return { canLeaveContainer, onEnterOnBlockSelection, onDeleteBlockSelection, onTypeReplaceBlockSelection, extendBlockSelection, moveOffBlockSelection, onEscape, onModA };
}
