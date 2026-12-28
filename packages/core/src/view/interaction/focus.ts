// Focus-out handling for the keep-selection rule: a 'block' selection is cleared once focus really
// leaves the root (watching keep-selection targets and orphaned focus on the way). Moved verbatim out
// of attachInteraction (view/interaction.ts).

import type { EditorState } from "../../store/types.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import { KEEP_SELECTION_ATTRIBUTE } from "./input-types.js";
import type { RegisteredView } from "./shared-selection-listener.js";
import type { InteractionState } from "./state.js";

export interface FocusCtx {
  root: HTMLElement;
  getState: () => EditorState;
  runDispatch: (build: (tx: Transaction) => Transaction) => TransactionResult;
  state: InteractionState;
  registered: RegisteredView;
  /** Pointer-selection sync (pointer.ts), flushed on the next key. */
  flushPointerSync: () => void;
}

export function createFocusHandlers(ctx: FocusCtx) {
  const { root, getState, runDispatch, state, registered, flushPointerSync } = ctx;

  // A 'block' selection is shown by block renderers as "selected" (edit controls
  // visible). It has no DOM correlate, so it would otherwise outlive the editor
  // losing focus. Clear it once focus has really left the root (a click on the page,
  // or focus moving to another editor or control). Focus moving between the root
  // and the block's own controls stays inside the root, so those interactions keep
  // the selection. A window blur keeps it (document.hasFocus() is false).
  // Editor-owned UI rendered outside the root (the drag handle, toolbar, menus,
  // portals) opts out by marking itself (or an ancestor) with
  // `data-jul-editor-keep-selection`: focus landing there keeps the selection.
  const keepSelectionSelector = `[${KEEP_SELECTION_ATTRIBUTE}]`;
  function isKeepSelectionTarget(node: unknown): boolean {
    return node instanceof Element && node.closest(keepSelectionSelector) !== null;
  }
  /** The element focused now, resolved through shadow roots. */
  function currentActiveElement(): Element | null {
    const rootNode = root.getRootNode();
    let active: Element | null = (rootNode instanceof ShadowRoot || rootNode instanceof Document ? rootNode.activeElement : null) ?? root.ownerDocument.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active;
  }
  // Focus parked on a keep-selection element no longer reaches the root's own focusout, so watch that
  // element until focus leaves it (back into the editor, or somewhere that should clear the selection).
  function watchKeepSelectionTarget(el: Element | null): void {
    if (state.watchedKeepTarget === el) return;
    state.watchedKeepTarget?.removeEventListener("focusout", onFocusOut as EventListener);
    state.watchedKeepTarget = el;
    el?.addEventListener("focusout", onFocusOut as EventListener);
  }
  const onPointerInput = (): void => { state.lastInputWasPointer = true; };
  const onKeyInput = (): void => {
    flushPointerSync();
    state.lastInputWasPointer = false;
    registered.paragraphClick = false;
  };
  // Focus orphaned on the body (its keep-selection control unmounted) fires no further focusout, so the selection would
  // outlive a later click elsewhere. Until focus or a pointer lands somewhere, watch the document for that move.
  function armOrphanedFocusWatch(): void {
    if (state.disarmOrphanWatch) return;
    const doc = root.ownerDocument;
    const onMove = (e: Event): void => {
      const t = e.target;
      state.disarmOrphanWatch?.();
      if (t instanceof Node && root.contains(t)) return;
      if (isKeepSelectionTarget(t)) { if (e.type === "focusin") watchKeepSelectionTarget(t as Element); return; }
      if (getState().selection?.type === "block") runDispatch((tx) => tx.setSelection(null));
    };
    state.disarmOrphanWatch = () => {
      doc.removeEventListener("pointerdown", onMove, true);
      doc.removeEventListener("focusin", onMove, true);
      state.disarmOrphanWatch = null;
    };
    doc.addEventListener("pointerdown", onMove, true);
    doc.addEventListener("focusin", onMove, true);
  }
  function onFocusOut(e: FocusEvent): void {
    const next = e.relatedTarget;
    if (next instanceof Node && root.contains(next)) { watchKeepSelectionTarget(null); return; }
    if (isKeepSelectionTarget(next)) { watchKeepSelectionTarget(next as Element); return; }
    const lost = e.target;
    // Only a control inside the root can be "swapped out" by its renderer; an external keep-selection
    // target (the drag handle) unmounting because focus left is the user leaving.
    const lostInsideRoot = lost instanceof Node && root.contains(lost);
    // An external keep-selection control that is already detached when its focusout fires was unmounted by its host
    // (a keyboard move re-renders the block, and the drag handle is rendered conditionally on the block's rect). That
    // is a re-render, not the user leaving: if nothing else took focus the selection stays.
    // Focusout fires before the control is detached, so only the last input tells a keyboard-driven re-render from a click
    // elsewhere (the host unmounts the handle right after a pointerdown outside too, and that is the user leaving).
    const lostKeepControl = isKeepSelectionTarget(lost) && !lostInsideRoot && !state.lastInputWasPointer;
    if (state.blurTimer !== null) clearTimeout(state.blurTimer);
    const selectionAtBlur = getState().selection;
    state.blurTimer = setTimeout(() => {
      state.blurTimer = null;
      if (getState().selection !== selectionAtBlur || getState().selection?.type !== "block") return;
      // A focused control that was unmounted (a renderer swapping its own controls) is not the user leaving.
      if (lostInsideRoot && lost instanceof Node && !lost.isConnected) return;
      const active = currentActiveElement();
      // An unmounted keep-selection control drops focus to the body; only a real focus move (to another element) leaves the editor.
      if (lostKeepControl && lost instanceof Node && !lost.isConnected && (!active || active === root.ownerDocument.body)) { armOrphanedFocusWatch(); return; }
      if (active && root.contains(active)) { watchKeepSelectionTarget(null); return; }
      // Window blur: keep the selection, and keep watching a keep-selection target so its later focusout still clears.
      if (!root.ownerDocument.hasFocus()) { watchKeepSelectionTarget(isKeepSelectionTarget(active) ? active : null); return; }
      // relatedTarget is null for some focus moves (e.g. a click on a non-focusable part of a keep-selection control); the settled activeElement is authoritative.
      if (isKeepSelectionTarget(active)) { watchKeepSelectionTarget(active); return; }
      watchKeepSelectionTarget(null);
      runDispatch((tx) => tx.setSelection(null));
    }, 0);
  }

  return { onFocusOut, watchKeepSelectionTarget, onPointerInput, onKeyInput };
}
