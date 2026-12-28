// Text-input handlers: typed characters, Shift+Enter, Backspace/Delete (incl. block boundaries) and Enter
// (incl. the empty-line container exits and Enter-confirmed input rules). Moved verbatim out of
// attachInteraction (view/interaction.ts).

import { cellIdAt } from "../../store/table.js";
import { contentLength, nextBlockInPreOrder, prevBlockInPreOrder, siblingsOf } from "../../store/store.js";
import type { Registry } from "../../model/schema.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import type { EditorState, Point, Selection, Store } from "../../store/types.js";
import type { Extensions } from "../interaction.js";
import { consumeInsertMarks } from "../marks.js";
import { buildDefaultInputRules, clearCodeBlockLangGrab, currentBlockInputRules, runInputRules } from "../input-rules.js";
import { promoteSelection, readDOMSelection } from "../selection.js";
import { graphemeStep, offsetAlignedText } from "./grapheme.js";
import { BACKWARD_TYPES, CONVERT_TO_PARAGRAPH_ON_BACKSPACE, LIST_ITEM_TYPES, PREFER_DOM_SELECTION_TYPES } from "./input-types.js";
import { collapsed, sameSelection } from "./selection-compare.js";
import type { InteractionState } from "./state.js";

// Stateless (pure functions of a passed-in ctx) -- one shared instance for
// every view, same rationale as model/builtins.ts's coreBlocks array.
const defaultInputRules = buildDefaultInputRules();

export interface TextInputCtx {
  root: HTMLElement;
  registry: Registry;
  getState: () => EditorState;
  runDispatch: (build: (tx: Transaction) => Transaction, typedChar?: string) => TransactionResult;
  extensions: Extensions;
  state: InteractionState;
  currentSelection: (e?: InputEvent) => Selection | null;
  targetRangesSelection: (e: InputEvent) => Selection | null;
  preOrderStart: (a: Point, b: Point) => Point;
  markTyping: () => void;
  visibleNeighbor: (store: Store, id: string, dir: 1 | -1) => string | null;
  isVoidBlock: (id: string) => boolean;
  canLeaveContainer: (id: string) => boolean;
  onEnterOnBlockSelection: (sel: Extract<Selection, { type: "block" }>) => void;
}

export function createTextInputHandlers(ctx: TextInputCtx) {
  const { root, registry, getState, runDispatch, extensions, state, currentSelection, targetRangesSelection, preOrderStart, markTyping, visibleNeighbor, isVoidBlock, canLeaveContainer, onEnterOnBlockSelection } = ctx;

  function onInsertText(e: InputEvent): void {
    const sel = currentSelection(e);
    if (!sel) return;
    if (!sameSelection(getState().selection, sel)) runDispatch((tx) => tx.setSelection(sel));
    const text = e.data ?? "";
    if (!text) return;
    state.inputRuleUndo = null; // a fresh edit always closes the previous rule's "undo window"
    if (sel.type === "cells") {
      // typing over a cells rectangle replaces the ANCHOR cell's whole
      // content (not just its head) and collapses -- matches the
      // expected behavior ("typing replaces the anchor cell content and collapses"),
      // distinct from an ordinary multi-block text selection's delete+insert.
      const cellId = cellIdAt(getState().store, registry, sel.tableId, sel.anchor[0], sel.anchor[1]);
      if (!cellId) return;
      const len = contentLength(getState().store.records.get(cellId)?.content);
      const caret: Point = { blockId: cellId, offset: text.length };
      markTyping();
      runDispatch((tx) => tx.replaceContent(cellId, 0, len, [{ type: "text", text }]).setSelection({ type: "text", anchor: caret, focus: caret }), e.inputType === "insertText" ? text : undefined);
      return;
    }
    if (sel.type !== "text") return;
    let caret: Point;
    if (collapsed(sel)) {
      const at = sel.anchor;
      const marks = consumeInsertMarks(getState(), extensions.marksRef, at, registry);
      caret = { blockId: at.blockId, offset: at.offset + text.length };
      markTyping(); // a plain typed character merges with adjacent typing
      runDispatch((tx) => tx.insertText(at, text, marks).setSelection({ type: "text", anchor: caret, focus: caret }), e.inputType === "insertText" ? text : undefined);
    } else {
      const start = preOrderStart(sel.anchor, sel.focus);
      const marks = consumeInsertMarks(getState(), extensions.marksRef, start, registry);
      caret = { blockId: start.blockId, offset: start.offset + text.length };
      markTyping(); // typing over a (same-block) selection is still a typed character
      runDispatch((tx) => tx.deleteRange(sel).insertText(start, text, marks).setSelection({ type: "text", anchor: caret, focus: caret }), e.inputType === "insertText" ? text : undefined);
    }
    // a "```lang" arm only survives typing that stays inside the SAME
    // just-converted block -- typing anywhere else closes the window.
    clearCodeBlockLangGrab(caret.blockId);
    // codeBlock's content is literal (`content: "code"`, not "inline") --
    // markdown auto-conversion ("# ", "- ", "**x**"...) must never fire
    // inside one (Notion/GitHub convention);
    // runInputRules itself has no notion of block content kind, so the gate
    // lives here, at input rules' one and only caller.
    const typedIntoRec = getState().store.records.get(caret.blockId);
    if (registry.blocks.get(typedIntoRec?.type ?? "")?.content === "code") return;
    // `state` MUST be a live getter, not a one-time snapshot: runInputRules
    // reads ctx.state.selection AGAIN after the matched handler's own dispatch
    // has already run (to find where that handler actually left the caret --
    // see inputRules.ts's doc comment), and a plain `{ state: getState() }`
    // property would freeze the pre-dispatch value, silently breaking the
    // Backspace-undoes-an-auto-conversion feature (found via e2e: it fell
    // through to the unrelated "convert heading to paragraph" default instead).
    const ruleCtx = {
      get state() {
        return getState();
      },
      registry,
      dispatch: runDispatch,
      marksRef: extensions.marksRef,
    };
    state.inputRuleUndo = runInputRules(ruleCtx, caret, currentBlockInputRules(ruleCtx.state, registry, caret.blockId), extensions.inputRules, defaultInputRules);
  }

  function onInsertLineBreak(e: InputEvent): void {
    // Shift+Enter: a literal '\n' inside the block's own text -- the root's
    // `white-space: pre-wrap` (rootStyle.ts) renders it as a visual line
    // break with no extra DOM structure needed.
    const sel = currentSelection(e);
    if (!sel || sel.type !== "text") return;
    markTyping(); // Shift+Enter's literal '\n' is a typed character too
    if (collapsed(sel)) {
      const at = sel.anchor;
      const caret: Point = { blockId: at.blockId, offset: at.offset + 1 };
      runDispatch((tx) => tx.insertText(at, "\n").setSelection({ type: "text", anchor: caret, focus: caret }));
    } else {
      const start = preOrderStart(sel.anchor, sel.focus);
      const caret: Point = { blockId: start.blockId, offset: start.offset + 1 };
      runDispatch((tx) => tx.deleteRange(sel).insertText(start, "\n").setSelection({ type: "text", anchor: caret, focus: caret }));
    }
  }

  /** Backspace with a collapsed caret at (blockId, 0): convert a heading/
   * quote/list item to a paragraph first (Notion -- a second Backspace is
   * what actually merges), select an adjacent void instead of merging into
   * it, or plain mergeBackward. Shared by the keydown-level boundary check
   * (authoritative, model-driven) and onDelete's beforeinput fallback. */
  function runBackwardBoundary(point: Point): void {
    const rec = getState().store.records.get(point.blockId);
    if (rec && CONVERT_TO_PARAGRAPH_ON_BACKSPACE.has(rec.type)) {
      runDispatch((tx) => tx.setType(point.blockId, "paragraph").setSelection({ type: "text", anchor: point, focus: point }));
      return;
    }
    const prevId = visibleNeighbor(getState().store, point.blockId, -1);
    if (!prevId) return;
    if (isVoidBlock(prevId)) {
      runDispatch((tx) => tx.setSelection({ type: "block", ids: [prevId] }));
      return;
    }
    // mergeBackward would merge into a closed toggle's hidden last child: only move the caret.
    const hiddenBetween = prevId !== prevBlockInPreOrder(getState().store, point.blockId);
    // prevBlockInPreOrder resolves to `point.blockId`'s own PARENT when
    // it's the first child of its container (siblingsOf's index<=0 branch) --
    // for an ordinary nested block that parent has real inline content to
    // merge/land in, but for an isolating child with no content slot of its
    // own (a tableCell, whose parent is a content:'none' tableRow) it does
    // not: neither a real merge (buildMergeBackwardOps already refuses to
    // cross an isolating boundary) nor a valid text-caret target exist here.
    // Matches "Backspace at cell start doesn't merge" -- a true no-op, not a
    // caret landing on a contentless block.
    const prevSpec = registry.blocks.get(getState().store.records.get(prevId)?.type ?? "");
    if (prevSpec?.content !== "inline" && prevSpec?.content !== "code") return;
    const caret: Point = { blockId: prevId, offset: contentLength(getState().store.records.get(prevId)?.content) };
    runDispatch((tx) => (hiddenBetween ? tx : tx.mergeBackward(point.blockId)).setSelection({ type: "text", anchor: caret, focus: caret }));
  }

  /** Delete/deleteContentForward with a collapsed caret at the block's own
   * end: select an adjacent void instead of merging into it, or plain
   * mergeBackward(next). Same sharing rationale as runBackwardBoundary. */
  function runForwardBoundary(point: Point): void {
    const nextId = visibleNeighbor(getState().store, point.blockId, 1);
    if (!nextId) return;
    if (isVoidBlock(nextId)) {
      runDispatch((tx) => tx.setSelection({ type: "block", ids: [nextId] }));
      return;
    }
    // Hidden children of a closed toggle sit in between: nothing visible to merge into this block.
    if (nextId !== nextBlockInPreOrder(getState().store, point.blockId)) return;
    runDispatch((tx) => tx.mergeBackward(nextId).setSelection({ type: "text", anchor: point, focus: point }));
  }

  function onDelete(e: InputEvent, inputType: string): void {
    state.inputRuleUndo = null;
    clearCodeBlockLangGrab(); // Backspace/Delete always closes the "```lang" arm window
    const raw = PREFER_DOM_SELECTION_TYPES.has(inputType) ? readDOMSelection(root) : ((e && targetRangesSelection(e)) ?? readDOMSelection(root));
    const sel = raw ? promoteSelection(getState().store, registry, raw) : raw;
    if (!sel || sel.type !== "text") return;
    if (!collapsed(sel)) {
      const start = preOrderStart(sel.anchor, sel.focus);
      runDispatch((tx) => tx.deleteRange(sel).setSelection({ type: "text", anchor: start, focus: start }));
      return;
    }
    const point = sel.anchor;
    const backward = BACKWARD_TYPES.has(inputType);
    const len = contentLength(getState().store.records.get(point.blockId)?.content);
    if (backward && point.offset === 0) {
      runBackwardBoundary(point);
      return;
    }
    if (!backward && point.offset === len) {
      runForwardBoundary(point);
      return;
    }
    // one whole grapheme cluster, not one UTF-16 code unit (see
    // graphemeStep's own doc comment).
    const text = offsetAlignedText(getState().store.records.get(point.blockId)?.content);
    const otherOffset = graphemeStep(text, point.offset, backward ? -1 : 1);
    const range: Selection = { type: "text", anchor: point, focus: { blockId: point.blockId, offset: otherOffset } };
    const caret: Point = { blockId: point.blockId, offset: Math.min(point.offset, otherOffset) };
    markTyping(); // one grapheme of Backspace/Delete merges with adjacent typing
    runDispatch((tx) => tx.deleteRange(range).setSelection({ type: "text", anchor: caret, focus: caret }));
  }

  function onInsertParagraph(e: InputEvent): void {
    state.inputRuleUndo = null;
    clearCodeBlockLangGrab(); // Enter always closes the "```lang" arm window unless it consumes it (trySetLanguageFromTyped, reached via the codeBlock keymap before beforeinput even fires)
    const sel = currentSelection(e);
    if (!sel) return;
    if (sel.type === "block") {
      onEnterOnBlockSelection(sel);
      return;
    }
    if (sel.type !== "text") return;
    if (collapsed(sel)) {
      const point = sel.anchor;
      const rec = getState().store.records.get(point.blockId);
      if (rec && LIST_ITEM_TYPES.has(rec.type) && contentLength(rec.content) === 0) {
        // Notion: Enter on an empty list item outdents it (if nested inside
        // another list item) or otherwise converts it to a paragraph.
        const { parentId } = siblingsOf(getState().store, point.blockId);
        const parentRec = parentId ? getState().store.records.get(parentId) : undefined;
        if (parentRec && LIST_ITEM_TYPES.has(parentRec.type)) runDispatch((tx) => tx.outdent(point.blockId));
        else runDispatch((tx) => tx.setType(point.blockId, "paragraph"));
        return;
      }
      // Same rule for an empty quote line: Enter ends the quote (becomes a
      // paragraph) instead of stacking empty quotes forever.
      if (rec && rec.type === "quote" && contentLength(rec.content) === 0 && rec.childIds.length === 0) {
        runDispatch((tx) => tx.setType(point.blockId, "paragraph"));
        return;
      }
      // Enter on an EMPTY last child of a text container (callout, toggle,
      // quote, list item, nested paragraph...) leaves the container: the
      // empty line moves out to become the container's next sibling (Notion).
      // Only where the line is admissible there and the container is a real
      // text block -- never out of a column/table cell structure.
      if (rec && rec.type === "paragraph" && contentLength(rec.content) === 0 && rec.childIds.length === 0 && canLeaveContainer(point.blockId)) {
        runDispatch((tx) => tx.outdent(point.blockId));
        return;
      }
      // the `onEnter`-flagged subset of input rules ("---"/"***"/
      // "___" -> divider -- see inputRules.ts's dividerRule doc comment)
      // confirms on Enter instead of the ordinary per-character phase
      // onInsertText runs below. Same content:'code' gate as onInsertText's
      // own (markdown auto-conversion never fires inside a codeBlock).
      if (rec && registry.blocks.get(rec.type)?.content === "inline") {
        const ruleCtx = {
          get state() {
            return getState();
          },
          registry,
          dispatch: runDispatch,
          marksRef: extensions.marksRef,
        };
        // capture the returned Point (not just whether it matched) --
        // this is the same Backspace-undoes-an-auto-conversion bookkeeping
        // onInsertText does below; discarding it left the Enter-confirmed
        // divider conversion with no recorded "undo window" at all.
        const result = runInputRules(ruleCtx, point, currentBlockInputRules(ruleCtx.state, registry, point.blockId), extensions.inputRules, defaultInputRules, "enter");
        if (result !== null) {
          state.inputRuleUndo = result;
          return;
        }
      }
    }
    const wasCollapsed = collapsed(sel);
    const point = wasCollapsed ? sel.anchor : preOrderStart(sel.anchor, sel.focus);
    // Enter at the very END of a heading starts a plain paragraph, not
    // another heading (Notion/Google Docs/BlockNote); a split mid-heading
    // keeps both halves headings.
    const splitRec = getState().store.records.get(point.blockId);
    const len = contentLength(splitRec?.content);
    const backType = wasCollapsed && splitRec?.type === "heading" && len > 0 && point.offset === len ? "paragraph" : undefined;
    // Enter over a non-collapsed selection is ONE undo step -- the
    // delete and the split are the same user action, so they go in the same
    // transaction instead of two separate (separately-undoable) dispatches.
    runDispatch((tx) => (wasCollapsed ? tx : tx.deleteRange(sel)).splitBlock(point, { type: backType, select: true }));
  }

  return { onInsertText, onInsertLineBreak, runBackwardBoundary, runForwardBoundary, onDelete, onInsertParagraph };
}
