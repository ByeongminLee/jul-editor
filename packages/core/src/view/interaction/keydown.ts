// Keydown dispatch: the suggestion menu gets navigation keys first, then Backspace-undo of an
// input rule, the extension keymap chain, Enter/Mod+A/undo shortcuts, Home/End and boundary
// Backspace/Delete, block/cells selection keys, Escape and void arrow entry. Moved verbatim out of
// attachInteraction (view/interaction.ts).

import type { Registry } from "../../model/schema.js";
import type { EditorState, Point, Selection } from "../../store/types.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import { contentLength } from "../../store/store.js";
import { isInsideVoidEvent } from "../dom.js";
import type { Extensions } from "../interaction.js";
import { comboFromEvent, currentBlockKeymap, dispatchKeymap } from "../keymap.js";
import type { KeymapCtx } from "../keymap.js";
import { collapsed } from "./selection-compare.js";
import type { InteractionState } from "./state.js";

export interface KeydownCtx {
  root: HTMLElement;
  registry: Registry;
  getState: () => EditorState;
  runDispatch: (build: (tx: Transaction) => Transaction, typedChar?: string) => TransactionResult;
  extensions: Extensions;
  state: InteractionState;
  /** The view's history hook (absent for a bare createView). */
  onHistory?: (direction: "undo" | "redo") => void;
  scheduleCaretScroll: () => void;
  flushPendingParagraph: () => void;
  flushComposition: () => void;
  syncedSelection: () => Selection | null;
  moveLineBoundary: (sel: Extract<Selection, { type: "text" }>, key: "Home" | "End", extend: boolean) => void;
  handleVoidArrowEntry: (e: KeyboardEvent) => void;
  onInsertLineBreak: (e: InputEvent) => void;
  runBackwardBoundary: (point: Point) => void;
  runForwardBoundary: (point: Point) => void;
  onEnterOnBlockSelection: (sel: Extract<Selection, { type: "block" }>) => void;
  onDeleteBlockSelection: (sel: Extract<Selection, { type: "block" }>) => void;
  onTypeReplaceBlockSelection: (sel: Extract<Selection, { type: "block" }>, char: string) => void;
  extendBlockSelection: (sel: Extract<Selection, { type: "block" }>, dir: 1 | -1) => void;
  moveOffBlockSelection: (sel: Extract<Selection, { type: "block" }>, dir: 1 | -1) => void;
  onEscape: (sel: Extract<Selection, { type: "text" }>) => void;
  onModA: () => void;
}

export function createKeydownHandler(ctx: KeydownCtx) {
  const { root, registry, getState, runDispatch, extensions, state, onHistory, scheduleCaretScroll, flushPendingParagraph, flushComposition, syncedSelection, moveLineBoundary, handleVoidArrowEntry, onInsertLineBreak, runBackwardBoundary, runForwardBoundary, onEnterOnBlockSelection, onDeleteBlockSelection, onTypeReplaceBlockSelection, extendBlockSelection, moveOffBlockSelection, onEscape, onModA } = ctx;

  function onKeyDown(e: KeyboardEvent): void {
    if (isInsideVoidEvent(e)) return;
    scheduleCaretScroll();
    if (e.isComposing || e.keyCode === 229) return; // never double-process a composition-confirming key
    flushPendingParagraph();
    flushComposition();

    // An open suggestion menu (slash/mention) gets first crack at navigation
    // keys (ArrowUp/Down/Enter/Escape, typically) before anything else.
    if (extensions.suggestions.handleKey(e)) {
      e.preventDefault();
      return;
    }

    const sel = syncedSelection();
    if (e.key !== "Shift" && (!e.shiftKey || (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) || sel?.type !== "block")) state.blockExtend = null;
    const mod = e.metaKey || e.ctrlKey;

    // Backspace-undoes-an-auto-conversion: only when the caret sits exactly
    // where the rule left it (nothing else happened since) -- checked before
    // every other Backspace path (including the extension keymap chain and
    // the offset-0 boundary rules below), since it's strictly more specific.
    if (state.inputRuleUndo && !mod && e.key === "Backspace" && sel?.type === "text" && collapsed(sel) && sel.anchor.blockId === state.inputRuleUndo.blockId && sel.anchor.offset === state.inputRuleUndo.offset) {
      e.preventDefault();
      state.inputRuleUndo = null;
      onHistory?.("undo");
      return;
    }
    state.inputRuleUndo = null; // any other key (or a non-matching Backspace) closes the "immediately after" window

    // Extension keymap priority chain: the current
    // block's own BlockSpec.keymap first, then every registerKeymap entry in
    // descending priority (the built-in default keymap is just another entry,
    // registered at the lowest priority by createEditor).
    {
      const combo = comboFromEvent(e);
      const state = getState();
      const keymapCtx: KeymapCtx = { state, registry, root, event: e, dispatch: runDispatch, marksRef: extensions.marksRef, onLinkRequest: extensions.onLinkRequest };
      if (dispatchKeymap(combo, keymapCtx, currentBlockKeymap(state, registry), extensions.keymaps)) {
        e.preventDefault();
        return;
      }
    }

    if (e.key === "Enter" && e.shiftKey && !mod && !e.altKey) {
      e.preventDefault();
      onInsertLineBreak(new InputEvent("beforeinput", { inputType: "insertLineBreak" }));
      return;
    }

    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      onModA();
      return;
    }

    // Cmd+Z/Cmd+Shift+Z: don't wait for the browser to fire beforeinput's
    // historyUndo/historyRedo -- since every edit here already preventDefaults
    // the native DOM mutation, Chromium's own undo manager has nothing
    // recorded and will NOT fire historyUndo at all (verified empirically).
    // The beforeinput historyUndo/historyRedo handler stays too, as a
    // harmless fallback for whatever unhandled/absorbed path DID let the
    // browser record something of its own.
    if (mod && !e.altKey && e.key.toLowerCase() === "z" && onHistory) {
      e.preventDefault();
      onHistory(e.shiftKey ? "redo" : "undo");
      return;
    }

    if (sel?.type === "text" && !mod && !e.altKey && (e.key === "Home" || e.key === "End")) {
      e.preventDefault();
      moveLineBoundary(sel, e.key, e.shiftKey);
      return;
    }

    if (sel?.type === "text" && !mod && collapsed(sel) && (e.key === "Backspace" || e.key === "Delete")) {
      // Handled here (from the MODEL's own selection), not left to beforeinput
      // reading a fresh DOM selection: (1) a beforeinput deleteContentForward
      // never fires at all when "forward" would delete INTO a
      // contenteditable=false void -- Chromium gives up silently rather than
      // asking us; (2) empirically, Chromium's own default keydown handling
      // for Backspace/Delete can itself re-canonicalize (BEFORE beforeinput
      // even fires) a caret sitting at offset 0 of a block nested right after
      // a sibling's own text to the END of that sibling's text instead --
      // reading window.getSelection() at that point would then see the WRONG
      // block entirely. The model's own last-committed selection has neither
      // problem. onDelete (beforeinput) keeps the same boundary logic too,
      // for callers that dispatch beforeinput directly (e.g. jsdom tests).
      const point = sel.anchor;
      if (e.key === "Backspace" && point.offset === 0) {
        e.preventDefault();
        runBackwardBoundary(point);
        return;
      }
      if (e.key === "Delete" && point.offset === contentLength(getState().store.records.get(point.blockId)?.content)) {
        e.preventDefault();
        runForwardBoundary(point);
        return;
      }
    }

    if ((sel?.type === "block" || sel?.type === "cells") && (e.key === "Backspace" || e.key === "Delete") && !mod) {
      e.preventDefault();
      if (sel.type === "block") onDeleteBlockSelection(sel);
      else runDispatch((tx) => tx.deleteRange(sel));
      return;
    }

    if (sel?.type === "block") {
      if (e.key === "Enter") {
        e.preventDefault();
        onEnterOnBlockSelection(sel);
        return;
      }
      if ((e.key === "ArrowDown" || e.key === "ArrowRight") && e.shiftKey) {
        e.preventDefault();
        extendBlockSelection(sel, 1);
        return;
      }
      if ((e.key === "ArrowUp" || e.key === "ArrowLeft") && e.shiftKey) {
        e.preventDefault();
        extendBlockSelection(sel, -1);
        return;
      }
      if ((e.key === "ArrowDown" || e.key === "ArrowRight") && !e.shiftKey) {
        e.preventDefault();
        moveOffBlockSelection(sel, 1);
        return;
      }
      if ((e.key === "ArrowUp" || e.key === "ArrowLeft") && !e.shiftKey) {
        e.preventDefault();
        moveOffBlockSelection(sel, -1);
        return;
      }
      if (!mod && !e.altKey && e.key.length === 1) {
        e.preventDefault();
        onTypeReplaceBlockSelection(sel, e.key);
        return;
      }
      return; // swallow other keys while block-selected (safe default, no native caret to move)
    }

    if (e.key === "Escape" && sel?.type === "text") {
      e.preventDefault();
      onEscape(sel);
      return;
    }

    if (!mod && (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowUp")) {
      handleVoidArrowEntry(e);
    }
  }

  return { onKeyDown };
}
