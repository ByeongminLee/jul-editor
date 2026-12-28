// Attach point of the view's interaction layer: wires the handler groups in view/interaction/ to the
// view's DOM events, owns the per-view state, and returns the Interaction handle. The public types
// (Extensions, InteractionDeps, Interaction) and the attachInteraction entry point stay here.

import type { PasteUrlInterceptor } from "./embed-paste.js";
import type { Registry } from "../model/schema.js";
import type { Transaction, TransactionResult } from "../store/transaction.js";
import type { EditorState } from "../store/types.js";
import type { ComposeRef } from "./ime.js";
import type { InputRuleEntry } from "./input-rules.js";
import type { KeymapEntry } from "./keymap.js";
import type { MarksRef } from "./marks.js";
import type { BlockEls } from "./render.js";
import type { SuggestionController } from "./suggestion.js";
import { createInteractionState } from "./interaction/state.js";
import { createCaretHandlers } from "./interaction/caret.js";
import { createPointerHandlers } from "./interaction/pointer.js";
import { createCompositionHandlers } from "./interaction/composition.js";
import { createKeydownHandler } from "./interaction/keydown.js";
import { createDomObserver } from "./interaction/dom-observer.js";
import { createFocusHandlers } from "./interaction/focus.js";
import { createCoreHelpers } from "./interaction/core-helpers.js";
import { createClipboardHandlers } from "./interaction/clipboard-handlers.js";
import { createBlockSelectionHandlers } from "./interaction/block-selection.js";
import { createTextInputHandlers } from "./interaction/text-input.js";
import { registerView, unregisterView } from "./interaction/shared-selection-listener.js";
import type { RegisteredView } from "./interaction/shared-selection-listener.js";
export { KEEP_SELECTION_ATTRIBUTE } from "./interaction/input-types.js";

/** Extension-point state, owned by createEditor and shared with this
 * view's interaction layer (a bare createView gets an empty/no-op set --
 * these are "extension points on the core EDITOR"). */
export interface Extensions {
  keymaps: KeymapEntry[];
  inputRules: InputRuleEntry[];
  suggestions: SuggestionController;
  pasteUrlInterceptors?: ReadonlySet<PasteUrlInterceptor>;
  marksRef: MarksRef;
  onLinkRequest: (currentHref: string | null) => Promise<string | null>;
  /** a one-shot signal this interaction layer sets to `true` immediately
   * before a dispatch that's a genuine "typing burst" character (insertText/
   * deleteContent-equivalent -- ordinary typing, Backspace/Delete of one
   * unit, Shift+Enter's literal '\n', IME/absorbed composition text) --
   * createEditor's `dispatch` reads it to decide history mergeability, then
   * resets it to `false`, so it never leaks into a LATER, unrelated dispatch
   * (a mark toggle, paste, input-rule/suggestion conversion, or any
   * structural edit) and wrongly folds that into the preceding typing entry.
   * Optional: a bare createView has no history to protect either way, so its
   * own default (no-op) extensions object doesn't need to carry one. */
  mergeIntent?: { current: boolean };
}

export interface InteractionDeps {
  root: HTMLElement;
  registry: Registry;
  blockEls: Map<string, BlockEls>;
  compose: ComposeRef;
  extensions: Extensions;
  getState: () => EditorState;
  runDispatch: (build: (tx: Transaction) => Transaction) => TransactionResult;
  /** Full re-render + MutationObserver takeRecords() drain (render.ts's
   * renderAll wrapped by index.ts) -- called after every DOM-affecting step
   * that did NOT already happen inside runDispatch. `forceIds` bypasses
   * render's "already matches" shortcuts for those block ids. */
  render: (forceIds?: ReadonlySet<string>) => void;
  restoreSelection: () => void;
  /** beforeinput's historyUndo/historyRedo -> the state owner's injected
   * history (createEditor). Absent for a bare createView (no history). */
  onHistory?: (direction: "undo" | "redo") => void;
}

export interface Interaction {
  /** Drains any MutationObserver records queued so far -- callers' own render()
   * must call this right after mutating the DOM ("자체 렌더 직후
   * observer.takeRecords()로 피드백 루프 차단"), so the observer callback never
   * sees (and tries to "revert") our own writes. */
  drainMutations(): void;
  /** Marks the NEXT shared-document selectionchange event for this view's
   * root as our own write ("우리가 selection을 쓸 때 발생하는 selectionchange는
   * 플래그로 무시") -- self-heals a few ms later even if that selectionchange
   * never actually fires (e.g. writing an unchanged selection). */
  suppressOwnWrite(): void;
  /** Forces the pending-composition safety net (flushComposition, normally
   * only run at the start of the next beforeinput/keydown) to run right now
   * -- for a PROGRAMMATIC caller (a toolbar button's click handler calling
   * `editor.commands.*`/`editor.update` directly: a command during composition
   * (toolbar Bold etc.) runs after the pending flush) that never fires a beforeinput/
   * keydown of its own and would otherwise bypass this entirely. A no-op
   * when there's nothing pending (compose.id is null, or composition is
   * still genuinely active -- can't force-end a live IME session). */
  flush(): void;
  /** True while a primary-button drag that started on this view's text is still held. */
  isPointerSelecting(): boolean;
  destroy(): void;
}

export function attachInteraction(deps: InteractionDeps): Interaction {
  const { root, registry, compose, extensions, getState, render, restoreSelection } = deps;
  const state = createInteractionState();
  const { runDispatch, isVoidBlock, visibleNeighbor, markTyping, admissibleUnits, sync, flushComposition, targetRangesSelection, currentSelection, preOrderStart } = createCoreHelpers({ root, registry, blockEls: deps.blockEls, compose, extensions, getState, baseRunDispatch: deps.runDispatch });
  const { handleVoidArrowEntry, scheduleCaretScroll, syncedSelection, moveLineBoundary } = createCaretHandlers({ root, registry, getState, runDispatch, state, visibleNeighbor, isVoidBlock });
  const { onCopy, onCut } = createClipboardHandlers({ registry, getState, runDispatch, preOrderStart, syncedSelection });
  const { canLeaveContainer, onEnterOnBlockSelection, onDeleteBlockSelection, onTypeReplaceBlockSelection, extendBlockSelection, moveOffBlockSelection, onEscape, onModA } = createBlockSelectionHandlers({ registry, getState, runDispatch, state, admissibleUnits, visibleNeighbor, isVoidBlock, markTyping });
  const { onInsertText, onInsertLineBreak, runBackwardBoundary, runForwardBoundary, onDelete, onInsertParagraph } = createTextInputHandlers({ root, registry, getState, runDispatch, extensions, state, currentSelection, targetRangesSelection, preOrderStart, markTyping, visibleNeighbor, isVoidBlock, canLeaveContainer, onEnterOnBlockSelection });
  const registered: RegisteredView = { root, registry, compose, getState, runDispatch, suppressed: false, pointerSelecting: false, lastInputWasPointer: () => state.lastInputWasPointer, paragraphClick: false, restoreSelection };
  const { onMouseDown, onClick, flushPointerSync } = createPointerHandlers({ root, registry, compose, getState, runDispatch, restoreSelection, state, registered });
  const { flushPendingParagraph, onBeforeInput, onInput, onCompositionStart, onCompositionEnd } = createCompositionHandlers({ root, registry, compose, extensions, getState, runDispatch, render, restoreSelection, state, sync, flushComposition, preOrderStart, scheduleCaretScroll, onInsertText, onInsertLineBreak, onDelete, onInsertParagraph, onHistory: deps.onHistory });
  const { onKeyDown } = createKeydownHandler({ root, registry, getState, runDispatch, extensions, state, onHistory: deps.onHistory, scheduleCaretScroll, flushPendingParagraph, flushComposition, syncedSelection, moveLineBoundary, handleVoidArrowEntry, onInsertLineBreak, runBackwardBoundary, runForwardBoundary, onEnterOnBlockSelection, onDeleteBlockSelection, onTypeReplaceBlockSelection, extendBlockSelection, moveOffBlockSelection, onEscape, onModA });

  const mo = createDomObserver({ root, compose, render, restoreSelection, sync });
  mo.observe(root, { childList: true, subtree: true, characterData: true });

  root.addEventListener("paste", scheduleCaretScroll);
  root.addEventListener("beforeinput", onBeforeInput as EventListener);
  root.addEventListener("input", onInput);
  root.addEventListener("compositionstart", onCompositionStart as EventListener);
  root.addEventListener("compositionend", onCompositionEnd);
  root.addEventListener("keydown", onKeyDown);
  root.addEventListener("copy", onCopy as EventListener);
  root.addEventListener("cut", onCut as EventListener);
  root.addEventListener("mousedown", onMouseDown);
  root.addEventListener("click", onClick);

  const { onFocusOut, watchKeepSelectionTarget, onPointerInput, onKeyInput } = createFocusHandlers({ root, getState, runDispatch, state, registered, flushPointerSync });
  root.ownerDocument.addEventListener("pointerdown", onPointerInput, true);
  root.ownerDocument.addEventListener("keydown", onKeyInput, true);
  root.addEventListener("focusout", onFocusOut);

  registerView(registered);

  return {
    drainMutations() {
      mo.takeRecords();
    },
    suppressOwnWrite() {
      registered.suppressed = true;
      // selectionchange is dispatched as its own task, not a microtask, so the
      // self-heal has to outlive at least one macrotask turn -- a
      // queueMicrotask() here clears the flag before the real event we're
      // suppressing even arrives, defeating the whole point (found via an
      // e2e flake: a moveOffBlockSelection write's own selectionchange came
      // back in as if it were an external one and re-dispatched a redundant
      // setSelection).
      setTimeout(() => {
        registered.suppressed = false;
      }, 0);
    },
    flush() {
      flushComposition();
    },
    isPointerSelecting: () => registered.pointerSelecting,
    destroy() {
      mo.disconnect();
      if (state.caretScrollFrame !== null) root.ownerDocument.defaultView?.cancelAnimationFrame(state.caretScrollFrame);
      if (state.pendingCompositionTimer !== null) clearTimeout(state.pendingCompositionTimer);
      root.removeEventListener("paste", scheduleCaretScroll);
      state.disarmOrphanWatch?.();
      state.stopPointerSelection?.();
      root.ownerDocument.removeEventListener("pointerdown", onPointerInput, true);
      root.ownerDocument.removeEventListener("keydown", onKeyInput, true);
      root.removeEventListener("beforeinput", onBeforeInput as EventListener);
      root.removeEventListener("input", onInput);
      root.removeEventListener("compositionstart", onCompositionStart as EventListener);
      root.removeEventListener("compositionend", onCompositionEnd);
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("copy", onCopy as EventListener);
      root.removeEventListener("cut", onCut as EventListener);
      root.removeEventListener("mousedown", onMouseDown);
      root.removeEventListener("click", onClick);
      root.removeEventListener("focusout", onFocusOut);
      watchKeepSelectionTarget(null);
      if (state.blurTimer !== null) clearTimeout(state.blurTimer);
      unregisterView(registered);
    },
  };
}
