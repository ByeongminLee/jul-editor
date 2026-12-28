import type { Registry } from "../../model/schema.js";
import type { EditorState } from "../../store/types.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import type { ComposeRef } from "../ime.js";
import { promoteSelection, readDOMSelection } from "../selection.js";
import { KEEP_SELECTION_ATTRIBUTE } from "./input-types.js";
import { sameSelection } from "./selection-compare.js";

// ---- shared document selectionchange listener ("여러 에디터가 한 페이지에
// 있으면 document 리스너 1개 공유") ----------------------------------------------

export interface RegisteredView {
  root: HTMLElement;
  registry: Registry;
  compose: ComposeRef;
  getState: () => EditorState;
  runDispatch: (build: (tx: Transaction) => Transaction) => TransactionResult;
  suppressed: boolean;
  /** A primary-button press that started on this view's text is still held: the browser is
   * extending a drag selection, so the live DOM selection is authoritative even over a 'block'
   * selection (a drag over a void turns into one, and dragging back must turn it into text again). */
  pointerSelecting: boolean;
  /** The last input on the page was a pointer (not a key): see readDOMSelection's `pointer`. */
  lastInputWasPointer: () => boolean;
  /** The current press is a triple (paragraph) click: its selection may end on the next block's
   * wrapper, a void included, which never means "select that block too". */
  paragraphClick: boolean;
  restoreSelection: () => void;
}

const registeredViews = new Set<RegisteredView>();
let sharedListenerAttached = false;

function onDocumentSelectionChange(): void {
  const domSel = window.getSelection();
  if (!domSel || domSel.rangeCount === 0 || !domSel.anchorNode) return;
  for (const v of registeredViews) {
    if (v.suppressed) {
      v.suppressed = false;
      continue;
    }
    if (v.compose.active) continue; // never fight a live composition
    const active = v.root.ownerDocument.activeElement;
    if (!v.pointerSelecting && active instanceof Element && !v.root.contains(active) && active.closest(`[${KEEP_SELECTION_ATTRIBUTE}]`)) continue;
    if (!v.root.contains(domSel.anchorNode)) continue;
    const cur = v.getState().selection;
    // Root-cause fix ("arrow keys into a
    // void block"): a 'block'/'cells' selection has no DOM correlate at all --
    // writeDOMSelection() deliberately no-ops for it, so the live DOM selection
    // can (and typically does) still show wherever the caret happened to be
    // BEFORE that selection was set. A selectionchange task is async and can be
    // delivered late (its queueing relative to our own suppressOwnWrite()
    // setTimeout(0) self-heal is not guaranteed), so a stale event describing
    // an EARLIER real write can arrive after the model has already moved on to
    // a deliberate block/cells selection. Recomputing "what the DOM shows" and
    // finding it differs from the current (intentionally DOM-less) selection
    // is expected, not a signal of an external change -- ignore it entirely
    // rather than racing a timing-based suppression flag.
    // A drag still in progress is not such a stale event: the browser is extending it right now.
    if (cur && cur.type !== "text" && !v.pointerSelecting) continue;
    const raw = readDOMSelection(v.root, { store: v.paragraphClick ? undefined : v.getState().store, registry: v.registry, pointer: v.lastInputWasPointer() });
    if (!raw) continue;
    // A drag that reaches a void becomes a 'block' selection only on release: selecting the void now
    // would reveal its edit controls mid-drag and shift the layout under the pointer.
    if (raw.type === "block" && v.pointerSelecting) continue; // outside a mapped content div (e.g. inside a void) -- leave model selection as-is
    const promoted = promoteSelection(v.getState().store, v.registry, raw);
    // Same for a text range promoted to blocks mid-drag (it left a table cell for the text around it).
    if (promoted.type === "block" && v.pointerSelecting) continue;
    if (sameSelection(cur, promoted)) {
      // The DOM may still show more than the model (a triple click's end on the next block, which the
      // pointer read clamped): rewrite it so the highlight and the next native edit match. A no-op
      // when the DOM already maps to the model.
      if (promoted.type === "text") v.restoreSelection();
      continue;
    }
    v.runDispatch((tx) => tx.setSelection(promoted));
  }
}

function ensureSharedListener(): void {
  if (sharedListenerAttached) return;
  sharedListenerAttached = true;
  document.addEventListener("selectionchange", onDocumentSelectionChange);
}


export function registerView(view: RegisteredView): void {
  registeredViews.add(view);
  ensureSharedListener();
}

export function unregisterView(view: RegisteredView): void {
  registeredViews.delete(view);
  if (registeredViews.size === 0 && sharedListenerAttached) {
    document.removeEventListener("selectionchange", onDocumentSelectionChange);
    sharedListenerAttached = false;
  }
}
