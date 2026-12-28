// Caret placement helpers: void-arrow entry, the caret-follow scroll, the live-DOM selection read
// (syncedSelection) and Home/End line boundaries. Moved verbatim out of attachInteraction
// (view/interaction.ts).

import { isText } from "../../model/canonical.js";
import type { Registry } from "../../model/schema.js";
import { contentLength } from "../../store/store.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import type { EditorState, Selection, Store } from "../../store/types.js";
import { findContentEl } from "../dom.js";
import { domFromPoint, promoteSelection, readDOMSelection, safeVoidSelection } from "../selection.js";
import { collapsed, sameSelection } from "./selection-compare.js";
import type { InteractionState } from "./state.js";

export interface CaretCtx {
  root: HTMLElement;
  registry: Registry;
  getState: () => EditorState;
  runDispatch: (build: (tx: Transaction) => Transaction) => TransactionResult;
  state: InteractionState;
  visibleNeighbor: (store: Store, id: string, dir: 1 | -1) => string | null;
  isVoidBlock: (id: string) => boolean;
}

export function createCaretHandlers(ctx: CaretCtx) {
  const { root, registry, getState, runDispatch, state, visibleNeighbor, isVoidBlock } = ctx;

  /** An arrow key at a text block's edge next to a void selects the void instead of jumping past it.
   * With Shift the selection becomes a block selection that takes in the void, so a text range never
   * spans a void (it would delete the void without ever showing it as selected). */
  function handleVoidArrowEntry(e: KeyboardEvent): void {
    const sel = getState().selection;
    if (!sel || sel.type !== "text" || (!e.shiftKey && !collapsed(sel))) return;
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    const store = getState().store;
    const point = sel.focus;
    const voidId = visibleNeighbor(store, point.blockId, dir);
    if (!voidId || !isVoidBlock(voidId)) return;
    const edgeOffset = dir === 1 ? contentLength(store.records.get(point.blockId)?.content) : 0;
    let atEdge = point.offset === edgeOffset;
    if (!atEdge && e.shiftKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      // Shift+Up/Down from anywhere on the block's first/last visual line leaves the block too.
      const content = findContentEl(root, point.blockId);
      const native = root.ownerDocument.defaultView?.getSelection();
      if (content && native?.focusNode) {
        const lineTop = (node: Node, offset: number): DOMRect => {
          const range = root.ownerDocument.createRange();
          range.setStart(node, offset);
          range.collapse(true);
          return range.getBoundingClientRect();
        };
        const edge = domFromPoint(content, edgeOffset);
        const current = lineTop(native.focusNode, native.focusOffset);
        const boundary = lineTop(edge.node, edge.offset);
        atEdge = !!current.height && !!boundary.height && Math.abs(current.top - boundary.top) < 2;
      }
    }
    if (!atEdge) return;
    e.preventDefault();
    if (!e.shiftKey) {
      runDispatch((tx) => tx.setSelection({ type: "block", ids: [voidId] }));
      return;
    }
    const next = safeVoidSelection(store, sel.anchor.blockId, voidId, point);
    if (next.type !== "block") return;
    state.blockExtend = { anchor: sel.anchor.blockId, focus: voidId, ids: next.ids };
    runDispatch((tx) => tx.setSelection(next));
  }

  function scheduleCaretScroll(): void {
    const win = root.ownerDocument.defaultView;
    if (!win || state.caretScrollFrame !== null) return;
    // Only an input that changed something follows the caret: a bare modifier, a shortcut or PageUp
    // must not pull a page the user scrolled away back to it.
    const before = getState();
    state.caretScrollFrame = win.requestAnimationFrame(() => {
      state.caretScrollFrame = null;
      if (getState() === before) return;
      const selection = win.getSelection();
      const modelSelection = getState().selection;
      if (modelSelection?.type !== "text" || !collapsed(modelSelection)) return;
      if (!root.contains(root.ownerDocument.activeElement) || !selection?.isCollapsed || !selection.focusNode || !root.contains(selection.focusNode)) return;
      const range = root.ownerDocument.createRange();
      range.setStart(selection.focusNode, selection.focusOffset);
      range.collapse(true);
      const caretRect = () => {
        const rect = range.getBoundingClientRect();
        if (rect.height || rect.width) return rect;
        const node = selection.focusNode!;
        return (node instanceof Element ? node : node.parentElement)?.getBoundingClientRect() ?? rect;
      };
      let rect = caretRect();
      if (!rect.height && !rect.width) return;
      for (let el: HTMLElement | null = root; el; el = el.parentElement) {
        const style = win.getComputedStyle(el);
        if (!/(auto|scroll)/.test(style.overflowY) || el.scrollHeight <= el.clientHeight) continue;
        const bounds = el.getBoundingClientRect();
        const delta = rect.bottom > bounds.bottom ? rect.bottom - bounds.bottom : rect.top < bounds.top ? rect.top - bounds.top : 0;
        if (delta) { el.scrollTop += delta > 0 ? Math.ceil(delta) : Math.floor(delta); rect = caretRect(); }
      }
      const delta = rect.bottom > win.innerHeight ? rect.bottom - win.innerHeight : rect.top < 0 ? rect.top : 0;
      if (delta) win.scrollBy(0, delta > 0 ? Math.ceil(delta) : Math.floor(delta));
    });
  }

  /** Recompute text selection from the live DOM before each keydown, including
   * the click→keydown gap before async selectionchange has reached the model.
   * Block/cells selections have no DOM correlate and remain model-owned. */
  function syncedSelection(): Selection | null {
    const modelSel = getState().selection;
    if (modelSel && modelSel.type !== "text") return modelSel;
    const raw = readDOMSelection(root);
    if (!raw) return modelSel; // no live DOM selection to reconcile against (e.g. not focused)
    const promoted = promoteSelection(getState().store, registry, raw);
    if (sameSelection(modelSel, promoted)) return modelSel;
    runDispatch((tx) => tx.setSelection(promoted));
    return promoted;
  }

  function moveLineBoundary(sel: Extract<Selection, { type: "text" }>, key: "Home" | "End", extend: boolean): void {
    const blockId = sel.focus.blockId;
    const native = root.ownerDocument.defaultView?.getSelection();
    // Let the browser locate the visual line edge (including soft wrapping),
    // but own the key's default so macOS End/Home cannot scroll the page.
    if (native && typeof native.modify === "function") {
      native.modify(extend ? "extend" : "move", key === "End" ? "forward" : "backward", "lineboundary");
      const moved = readDOMSelection(root);
      if (moved?.type === "text" && moved.focus.blockId === blockId) {
        runDispatch((tx) => tx.setSelection(moved));
        return;
      }
    }
    // Jsdom/older engines lack Selection.modify; logical newline
    // boundaries preserve keyboard navigation without a geometry engine.
    const text = (getState().store.records.get(blockId)?.content ?? []).map((inl) => isText(inl) ? inl.text : "\uFFFC").join("");
    const end = text.indexOf("\n", sel.focus.offset);
    const offset = key === "End" ? (end < 0 ? text.length : end) : (sel.focus.offset === 0 ? 0 : text.lastIndexOf("\n", sel.focus.offset - 1) + 1);
    const point = { blockId, offset };
    runDispatch((tx) => tx.setSelection({ type: "text", anchor: extend ? sel.anchor : point, focus: point }));
  }

  return { handleVoidArrowEntry, scheduleCaretScroll, syncedSelection, moveLineBoundary };
}
