import type { Point } from "../../store/types.js";

// Mutable state of one attachInteraction() call. Every handler group reads and writes
// it through this object (state.x) instead of closure variables, so the groups can live
// in their own modules.
export interface InteractionState {
  /** Backspace-undoes-an-auto-conversion (Notion/Google Docs behavior): the caret position an input
   * rule's OWN single, non-mergeable history commit left behind. A Backspace whose (freshly resynced)
   * caret still sits exactly there just calls history.undo() -- reverting that one commit IS "revert to
   * literal text", no separate undo-closure bookkeeping needed. Cleared on any other edit (the window is
   * "immediately after"). */
  inputRuleUndo: Point | null;
  /** The block-selection range being grown by Shift+Arrow. */
  blockExtend: { anchor: string; focus: string; ids: string[] } | null;
  /** One-shot: the void selected by the mousedown that the next click must not undo. */
  justSelectedVoidId: string | null;
  /** Ends the active pointer drag listeners, if any. */
  stopPointerSelection: (() => void) | null;
  /** Pending pointer-selection sync (true = paragraph click), flushed on the next key or click. */
  pendingPointerSync: boolean | null;
  /** The block under the pointer where the last drag was released. */
  releaseBlockId: string | null;
  /** requestAnimationFrame handle for the caret-follow scroll. */
  caretScrollFrame: number | null;
  /** Block that a composition-ended Enter paragraph split waits on. */
  pendingCompositionParagraph: string | null;
  /** Timer that runs the pending composition replay. */
  pendingCompositionTimer: ReturnType<typeof setTimeout> | null;
  /** Deferred replay of a composition-ended Enter. */
  pendingCompositionReplay: (() => void) | null;
  /** The keep-selection element whose focusout is currently watched. */
  watchedKeepTarget: Element | null;
  /** The last input on the page was a pointer (not a key). */
  lastInputWasPointer: boolean;
  /** Stops watching an orphaned focus (see armOrphanedFocusWatch). */
  disarmOrphanWatch: (() => void) | null;
  /** Timer for the deferred focus-out check. */
  blurTimer: ReturnType<typeof setTimeout> | null;
}

export function createInteractionState(): InteractionState {
  return {
    inputRuleUndo: null,
    blockExtend: null,
    justSelectedVoidId: null,
    stopPointerSelection: null,
    pendingPointerSync: null,
    releaseBlockId: null,
    caretScrollFrame: null,
    pendingCompositionParagraph: null,
    pendingCompositionTimer: null,
    pendingCompositionReplay: null,
    watchedKeepTarget: null,
    lastInputWasPointer: false,
    disarmOrphanWatch: null,
    blurTimer: null,
  };
}
