// IME composition and the beforeinput/input absorb path: beforeinput dispatch by inputType, the
// composition start/end bookkeeping and the deferred Enter replay after a composition. Moved verbatim
// out of attachInteraction (view/interaction.ts).

import type { ComposeRef } from "../ime.js";
import type { Registry } from "../../model/schema.js";
import type { EditorState, Point } from "../../store/types.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import { closestBlockId, isInsideVoidEvent } from "../dom.js";
import type { Extensions } from "../interaction.js";
import { promoteSelection, readDOMSelection } from "../selection.js";
import { DELETE_TYPES } from "./input-types.js";
import { collapsed, sameSelection } from "./selection-compare.js";
import type { InteractionState } from "./state.js";

export interface CompositionCtx {
  root: HTMLElement;
  registry: Registry;
  compose: ComposeRef;
  extensions: Extensions;
  getState: () => EditorState;
  runDispatch: (build: (tx: Transaction) => Transaction) => TransactionResult;
  render: (forceIds?: ReadonlySet<string>) => void;
  restoreSelection: () => void;
  state: InteractionState;
  sync: (blockId: string | null) => void;
  flushComposition: () => void;
  preOrderStart: (a: Point, b: Point) => Point;
  scheduleCaretScroll: () => void;
  onInsertText: (e: InputEvent) => void;
  onInsertLineBreak: (e: InputEvent) => void;
  onDelete: (e: InputEvent, inputType: string) => void;
  onInsertParagraph: (e: InputEvent) => void;
  /** The view's history hook (absent for a bare createView). */
  onHistory?: (direction: "undo" | "redo") => void;
}

export function createCompositionHandlers(ctx: CompositionCtx) {
  const { root, registry, compose, extensions, getState, runDispatch, render, restoreSelection, state, sync, flushComposition, preOrderStart, scheduleCaretScroll, onInsertText, onInsertLineBreak, onDelete, onInsertParagraph, onHistory } = ctx;

  function flushPendingParagraph(): void {
    if (!state.pendingCompositionReplay) return;
    if (state.pendingCompositionTimer !== null) clearTimeout(state.pendingCompositionTimer);
    state.pendingCompositionTimer = null;
    const replay = state.pendingCompositionReplay;
    state.pendingCompositionReplay = null;
    replay();
  }

  function onBeforeInput(e: InputEvent): void {
    if (isInsideVoidEvent(e)) return;
    scheduleCaretScroll();
    if (!compose.active) flushPendingParagraph();
    if (compose.active && e.inputType === "insertParagraph") {
      e.preventDefault();
      state.pendingCompositionParagraph = compose.id;
      return;
    }
    if (e.isComposing) return; // composition owns the DOM; absorbed via 'input'/compositionend
    flushComposition();
    const type = e.inputType;
    if (type === "insertText" || type === "insertReplacementText") {
      e.preventDefault();
      onInsertText(e);
      return;
    }
    if (type === "insertLineBreak") {
      e.preventDefault();
      onInsertLineBreak(e);
      return;
    }
    if (DELETE_TYPES.has(type)) {
      e.preventDefault();
      onDelete(e, type);
      return;
    }
    if (type === "insertParagraph") {
      e.preventDefault();
      onInsertParagraph(e);
      return;
    }
    if (type === "historyUndo") {
      e.preventDefault();
      onHistory?.("undo");
      return;
    }
    if (type === "historyRedo") {
      e.preventDefault();
      onHistory?.("redo");
      return;
    }
    // Unhandled inputType (paste/drop/... -- later tasks): don't
    // preventDefault, let the browser edit the DOM, absorb it via 'input'.
  }

  function onInput(e: Event): void {
    if (isInsideVoidEvent(e)) return;
    if (compose.id) {
      sync(compose.id); // every input during composition
      return;
    }
    const blockId = closestBlockId(e.target, root);
    if (blockId) {
      sync(blockId); // absorb path for an unhandled/undefaulted beforeinput
      restoreSelection();
    }
  }

  function onCompositionStart(e: CompositionEvent): void {
    if (isInsideVoidEvent(e)) return;
    if (state.pendingCompositionTimer !== null) clearTimeout(state.pendingCompositionTimer);
    state.pendingCompositionTimer = null;
    state.pendingCompositionReplay = null;
    state.pendingCompositionParagraph = null;
    flushComposition();
    const raw = readDOMSelection(root);
    const sel = raw && promoteSelection(getState().store, registry, raw);
    if (!sel || sel.type !== "text") return;
    if (!sameSelection(raw, sel)) runDispatch((tx) => tx.setSelection(sel));
    let point: Point;
    if (!collapsed(sel)) {
      // a composition can't span our block boundaries -- collapse first.
      const start = preOrderStart(sel.anchor, sel.focus);
      runDispatch((tx) => tx.deleteRange(sel).setSelection({ type: "text", anchor: start, focus: start }));
      point = start;
    } else {
      point = sel.anchor;
    }
    compose.id = point.blockId;
    compose.active = true;
    // A stored-mark override (Mod+b with a collapsed caret) is consumed here,
    // exactly once, same one-shot contract as onInsertText's
    // consumeInsertMarks -- composed text has no marked DOM of its own to
    // physically sit inside of (unlike composing next to already-marked
    // text, which inherits for free), so ime.ts's syncBlockFromDOM needs the
    // pre-composition content + offset to know which substring to wrap.
    const override = extensions.marksRef.stored;
    extensions.marksRef.stored = null;
    if (override !== null) {
      compose.overrideMarks = override;
      compose.startContent = getState().store.records.get(point.blockId)?.content ?? [];
      compose.startOffset = point.offset;
    } else {
      compose.overrideMarks = null;
      compose.startContent = null;
      compose.startOffset = null;
    }
  }

  function onCompositionEnd(e: CompositionEvent): void {
    compose.active = false;
    sync(compose.id);
    const blockId = state.pendingCompositionParagraph;
    state.pendingCompositionParagraph = null;
    if (blockId && e.data) {
      // Some browsers send the final input after compositionend.
      state.pendingCompositionReplay = () => {
        if (compose.id !== blockId) return;
        sync(blockId);
        render(new Set([blockId]));
        restoreSelection();
        const selection = getState().selection;
        if (!root.contains(root.ownerDocument.activeElement) || selection?.type !== "text" || selection.focus.blockId !== blockId) return;
        const key = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
        root.dispatchEvent(key);
        if (!key.defaultPrevented) onInsertParagraph(new InputEvent("beforeinput", { inputType: "insertParagraph" }));
      };
      state.pendingCompositionTimer = setTimeout(flushPendingParagraph, 0);
      return;
    }
    if (compose.id) {
      render(new Set([compose.id]));
      restoreSelection();
    }
  }

  return { flushPendingParagraph, onBeforeInput, onInput, onCompositionStart, onCompositionEnd };
}
