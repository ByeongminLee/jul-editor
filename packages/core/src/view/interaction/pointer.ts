// Pointer selection: the void-block click, the to-do marker toggle, the drag-selection lifecycle
// (startPointerSelection, release sync), the void-spanning drag extension and the plain-click
// promotion (onClick). Moved verbatim out of attachInteraction (view/interaction.ts).

import type { ComposeRef } from "../ime.js";
import type { Registry } from "../../model/schema.js";
import type { EditorState, Selection, Store } from "../../store/types.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import { spannedTopBlocks } from "../../store/store.js";
import { BLOCK_ATTR, closestBlockId, CONTENT_ATTR, DECORATION_ATTR, ID_ATTR, isInsideVoidEvent } from "../dom.js";
import { isVoidSpec } from "../render.js";
import { pointFromDOM, promoteSelection, readDOMSelection, safeVoidSelection } from "../selection.js";
import type { RegisteredView } from "./shared-selection-listener.js";
import { sameSelection } from "./selection-compare.js";
import type { InteractionState } from "./state.js";

export interface PointerCtx {
  root: HTMLElement;
  registry: Registry;
  compose: ComposeRef;
  getState: () => EditorState;
  runDispatch: (build: (tx: Transaction) => Transaction) => TransactionResult;
  restoreSelection: () => void;
  state: InteractionState;
  registered: RegisteredView;
}

export function createPointerHandlers(ctx: PointerCtx) {
  const { root, registry, compose, getState, runDispatch, restoreSelection, state, registered } = ctx;

  // ---- void-block click ---------------------------
  // A void's own inner interactive UI (e.g. an alt-text <input>, a retry
  // <button>) must keep working normally -- only a click OUTSIDE those
  // elements (but still inside the void's container) selects the block.
  // Clicking in ordinary text right after/before a void is untouched (target
  // is never inside a void container there, so this no-ops and the browser's
  // normal click -> selectionchange path runs as usual).

  // One-shot -- set the instant a void mousedown above selects
  // a block, consumed by the very next 'click' (see onClick's own doc
  // comment for why this exists: a real click's mouseup/click can land on a
  // totally different element than its own mousedown did). Never carried
  // past that one click.

  function onMouseDown(e: MouseEvent): void {
    // Every new mousedown starts a fresh gesture -- clear
    // whatever the LAST one left behind first, unconditionally (even when
    // THIS mousedown isn't inside a void). A flag left set past its own
    // click is possible: when mousedown and mouseup land on different
    // elements (exactly the race this whole guard exists for), some
    // browsers skip firing 'click' entirely instead of firing it on their
    // common ancestor, so the one-shot flag would otherwise survive
    // untouched into a LATER, wholly unrelated click and wrongly swallow it
    // (e.g. a real "click elsewhere to deselect" a while after the fact).
    state.justSelectedVoidId = null;
    registered.paragraphClick = false;
    if (toggleTodoFromMarker(e)) return;
    if (!isInsideVoidEvent(e)) {
      if (e.button === 0) startPointerSelection(e.detail >= 3);
      return;
    }
    const target = e.target;
    // isInsideVoid also matches a decoration container now (chrome next
    // to an editable block, e.g. the code language select) -- that's not a
    // void block, so it must never be treated as a void-selection click; let
    // the browser handle the click on its own chrome normally.
    if (target instanceof Element && target.closest(`[${DECORATION_ATTR}]`)) return;
    if (target instanceof Element && target.closest("input, textarea, select, button")) return;
    const blockId = closestBlockId(e.target, root);
    if (!blockId) return;
    e.preventDefault(); // don't let the browser try to place a caret inside contenteditable=false
    // preventDefault on mousedown also cancels the browser's own focus-follows-
    // click behavior -- without an explicit focus() here, the root would stay
    // (or become) unfocused, so a subsequent Backspace/Delete/arrow keydown
    // would never even reach our own keydown listener.
    root.focus({ preventScroll: true });
    state.justSelectedVoidId = blockId;
    runDispatch((tx) => tx.setSelection({ type: "block", ids: [blockId] }));
  }

  /** A primary press in a to-do's marker gutter -- on the block wrapper
   * itself (where a host's CSS draws the checkbox, e.g. a `::before`), left
   * of its content div and within the content's own line box -- toggles
   * `checked` instead of placing a caret. A press on the text, or anywhere
   * once the root is not editable, is left alone. */
  function toggleTodoFromMarker(e: MouseEvent): boolean {
    if (e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || root.getAttribute("contenteditable") === "false") return false;
    const target = e.target;
    if (!(target instanceof Element) || !target.hasAttribute(BLOCK_ATTR) || !root.contains(target)) return false;
    const blockId = target.getAttribute(ID_ATTR);
    const rec = blockId ? getState().store.records.get(blockId) : undefined;
    if (!blockId || !rec || rec.type !== "todoListItem") return false;
    const content = target.querySelector(`:scope > [${CONTENT_ATTR}]`);
    if (!content) return false;
    const rect = content.getBoundingClientRect();
    if (rect.height === 0 || e.clientX >= rect.left || e.clientY < rect.top || e.clientY > rect.bottom) return false;
    e.preventDefault();
    const checked = rec.props.checked === true;
    runDispatch((tx) => tx.setProps(blockId, { checked: !checked }));
    return true;
  }

  /** A primary press on text starts a native drag selection: while it is held the shared
   * selectionchange listener follows the live DOM selection even over a 'block' selection (see
   * RegisteredView.pointerSelecting). The release ends it; a drag that ended as a 'block' selection
   * (over a void) then gets its leftover native highlight cleared by restoreSelection. */
  function startPointerSelection(paragraph: boolean): void {
    registered.pointerSelecting = true;
    registered.paragraphClick = paragraph;
    const doc = root.ownerDocument;
    const onRelease = (e?: Event): void => {
      // the block under the pointer, read now: selecting a void later reveals its controls and moves the layout
      const hit = e instanceof MouseEvent ? (doc.elementFromPoint?.(e.clientX, e.clientY) ?? null) : null;
      state.releaseBlockId = hit && root.contains(hit) ? closestBlockId(hit, root) : null;
      doc.removeEventListener("mouseup", onRelease, true);
      doc.defaultView?.removeEventListener("blur", onRelease);
      state.stopPointerSelection = null;
      if (!registered.pointerSelecting) return;
      registered.pointerSelecting = false;
      // Sync once the release's own selectionchange (if any) has landed. Not inside mouseup itself:
      // a selection write there makes Chrome treat the drag as a click and collapse it. A key pressed
      // before then (typing straight after a triple click) syncs first, in onKeyInput.
      state.pendingPointerSync = paragraph;
      setTimeout(flushPointerSync, 0);
    };
    state.stopPointerSelection?.();
    state.stopPointerSelection = () => {
      doc.removeEventListener("mouseup", onRelease, true);
      doc.defaultView?.removeEventListener("blur", onRelease);
      state.stopPointerSelection = null;
      registered.pointerSelecting = false;
    };
    doc.addEventListener("mouseup", onRelease, true);
    doc.defaultView?.addEventListener("blur", onRelease);
  }
  /** The block under the pointer where the last drag was released, for extendPastVoids. */
  function flushPointerSync(): void {
    if (state.pendingPointerSync === null) return;
    const paragraph = state.pendingPointerSync;
    state.pendingPointerSync = null;
    syncPointerSelection(paragraph);
  }

  /** A drag that passes one or more void blocks (a chart, an image) spans whole blocks: the voids have
   * no text to put in a text range, so a range over them would select (and delete) blocks that never
   * show as selected. Chrome also often leaves the native selection stuck at or before the first void,
   * since it will not extend a selection across a contenteditable=false island. So when a void lies
   * between the press and the release (the block under the pointer on release, else the native
   * focus), the result is a 'block' selection over the top-level blocks from one to the other. Null
   * when no void stands in the way (the read selection is kept as it is). */
  function extendPastVoids(read: Selection | null, releaseId: string | null): Selection | null {
    const anchorNode = root.ownerDocument.getSelection()?.anchorNode ?? null;
    const anchorId = read?.type === "text" ? read.anchor.blockId : anchorNode && root.contains(anchorNode) ? closestBlockId(anchorNode, root) : null;
    const store = getState().store;
    const targetId = releaseId && store.records.has(releaseId) ? releaseId : read?.type === "text" ? read.focus.blockId : null;
    if (!anchorId || !targetId) return null;
    const span = spannedTopBlocks(store, anchorId, targetId);
    if (span.length < 2) return null;
    const anchorTop = topIn(store, anchorId, span);
    if (!anchorTop) return null;
    const blocked = span.some((id) => {
      if (id === anchorTop) return false;
      const type = store.records.get(id)?.type;
      return type !== undefined && isVoidSpec(registry.blocks.get(type));
    });
    if (!blocked) return null;
    const point = anchorNode ? pointFromDOM(root, anchorNode, root.ownerDocument.getSelection()?.anchorOffset ?? 0) : null;
    return point ? safeVoidSelection(store, anchorId, targetId, point) : null;
  }

  /** The member of `span` (sibling ids) that is `id` or one of its ancestors. */
  function topIn(store: Store, id: string, span: string[]): string | null {
    let cur: string | null = id;
    while (cur) {
      if (span.includes(cur)) return cur;
      cur = store.records.get(cur)?.parentId ?? null;
    }
    return null;
  }

  /** Takes the released pointer selection into the model (a drag that ended on a void becomes a
   * 'block' selection here) and rewrites the DOM to match it (clamped ends, cleared highlight). */
  function syncPointerSelection(paragraph: boolean): void {
    if (compose.active) return;
    const cur = getState().selection;
    const release = state.releaseBlockId;
    state.releaseBlockId = null;
    const read = readDOMSelection(root, { store: paragraph ? undefined : getState().store, registry, pointer: true });
    const raw = (!paragraph && extendPastVoids(read, release)) || read;
    if (!raw) {
      if (cur?.type === "block") restoreSelection();
      return;
    }
    const promoted = promoteSelection(getState().store, registry, raw);
    if (!sameSelection(cur, promoted)) runDispatch((tx) => tx.setSelection(promoted));
    else restoreSelection();
  }

  /** a plain click while the model selection is already 'block'/'cells'
   * (e.g. clicking into a different table cell right after a cells-rectangle
   * selection) has no other way back to 'text' -- the SHARED document
   * selectionchange listener deliberately
   * ignores every DOM/model mismatch whenever the current selection isn't
   * 'text' (a stale/delayed event from an EARLIER write racing against a
   * deliberate block/cells selection is expected there, not external -- see
   * that function's own comment); relaxing that guard broadly risks
   * reintroducing the exact async race it was written to fix. This is a
   * separate, synchronous 'click' listener instead: by the time 'click'
   * fires, the browser has already placed its own new native selection (no
   * delayed-task race to protect against here), so promoting the CURRENT
   * live DOM selection is always correct. No-ops for a void click (onMouseDown
   * above already owns that) or when the model is already 'text' (the shared
   * listener already handles that case).
   *
   * A real trusted click's own 'mouseup'/'click' can land on a
   * DIFFERENT element than its 'mousedown' did, if the mousedown's own
   * synchronous handler (onMouseDown above) already caused a layout shift by
   * the time mouseup is dispatched a few ms later -- e.g. selecting a void
   * block reveals new same-flow UI (a caption input, e.g. the
   * image view) that grows the page and pushes whatever WAS at that pixel
   * further down, so 'click' fires on an unrelated paragraph the user never
   * touched. Left unguarded, this function would then "correctly" (by its
   * own rule above) read that unrelated paragraph's now-real DOM caret and
   * promote it, silently undoing the void selection onMouseDown just made in
   * the very same physical gesture. justSelectedVoidId is a one-shot guard
   * against exactly that: this click is still part of that same gesture. */
  function onClick(e: MouseEvent): void {
    if (state.justSelectedVoidId !== null) {
      state.justSelectedVoidId = null;
      return;
    }
    if (isInsideVoidEvent(e)) return;
    // A press that started on text: take its selection now, before a control the user reaches
    // for next (a toolbar select) can act on the previous one. The browser has settled the
    // selection by 'click', so this never fights the drag.
    if (state.pendingPointerSync !== null) {
      flushPointerSync();
      return;
    }
    const cur = getState().selection;
    if (!cur || cur.type === "text") return;
    const raw = readDOMSelection(root, { store: getState().store, registry, pointer: true });
    if (!raw) return;
    const promoted = promoteSelection(getState().store, registry, raw);
    if (sameSelection(cur, promoted)) return;
    runDispatch((tx) => tx.setSelection(promoted));
  }

  return { onMouseDown, onClick, flushPointerSync };
}
