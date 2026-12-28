// useDragHandle: the headless engine behind <Editor.DragHandle> (sibling
// reorder + indent-level drop). Two independent ways to move a block, both
// ending at the same `editor.moveBlockTo` (or a chain of it, for a multi-
// block selection):
//  - pointer: pointer capture on the handle itself (not HTML5 DnD, so it
//    keeps working inside/around a contenteditable), hit-testing the block
//    under the pointer via core's `getBlockAtPoint` every rAF tick;
//  - keyboard: the SAME handle element, focusable -- Space picks a block (or
//    the current block-selection) up, ArrowUp/Down commits one sibling-swap
//    step at a time (mirrors core's own Mod+Shift+ArrowUp/Down keymap, just
//    entered through the handle instead of the text caret), Space/Enter
//    drops (keeps the moves), Escape cancels (undoes every step taken).
//
// Hover tracking uses pointermove; the selected block id is subscribed to so
// keyboard users can reach the handle before any pointer activity. The
// selector stays equal while typing in the same block, avoiding rerenders.
import type { Editor as CoreEditor, Store } from "@jul-editor/core";
import { cellPosition, comparePreOrder, resolveMoveTarget } from "@jul-editor/core";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useEditor, useEditorState, useReadOnly } from "../hooks.js";
import { LabelsContext, useEditorContext } from "../context.js";
import { computeDropTarget, dropIndicatorRect as computeIndicatorRect } from "./drop-target.js";
import type { DropTarget } from "./drop-target.js";

export type { DropTarget, MoveBlockPlacement } from "./drop-target.js";

/** How far left of the text the fixed handle's gutter reaches. */
const HANDLE_GUTTER_PX = 64;

function menuOpen(handle: HTMLElement | null): boolean {
  return handle?.getAttribute("aria-expanded") === "true";
}

interface DragState {
  mode: "pointer" | "keyboard";
  /** Doc-order ids being moved together (a multi-block selection drags as a
   * set, "in order"). */
  ids: string[];
  /** Only ever set in pointer mode (a live preview before the drop commits);
   * keyboard mode commits each arrow step immediately instead, same as core's
   * own Mod+Shift+Arrow. */
  dropTarget: DropTarget | null;
  /** Keyboard mode only: how many arrow-step moves have committed so far in
   * this pick-up -- Escape undoes exactly this many. */
  steps: number;
}

export interface DragHandleProps {
  tabIndex: 0;
  role: "button";
  "aria-roledescription": string;
  "aria-pressed": boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void;
  /** Spread it onto the handle element. A handle rendered conditionally (on `blockId`/`rect`) can be unmounted and re-created
   * by the re-render a keyboard move causes; the replacement takes focus back so Space/Arrow keep driving the move. */
  ref: (el: HTMLElement | null) => void;
  /** Focusing the handle must not clear a block selection (core clears it when focus leaves the editor). */
  "data-jul-editor-keep-selection": "";
  /** Marks the handle as editor UI, so the hook treats a pointerdown / hover on it as "still in the
   * editor" even when the handle is rendered outside the `<Editor.Content>` parent container. */
  "data-jul-editor-drag-handle": "";
}

export interface DragIndicatorRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface UseDragHandleResult {
  /** The block the handle is currently attached to: hovered, or (while
   * dragging) the first of the moving set. Null when nothing is hovered. */
  blockId: string | null;
  rect: DOMRect | null;
  dragging: boolean;
  dropTarget: DropTarget | null;
  dropIndicatorRect: DragIndicatorRect | null;
  /** ARIA live-region text -- render it into a `role="status"`/
   * `aria-live="polite"` element (this hook has no markup of its own). */
  announcement: string;
  getHandleProps(): DragHandleProps;
}

function blockHandleIsVisible(rect: DOMRect, root: HTMLElement | null): boolean {
  if (typeof window === "undefined") return false;
  const rootRect = root?.getBoundingClientRect();
  // The handle is fixed-position and 24px high. A selected block can remain
  // in editor state after its canvas has scrolled out of view.
  const handleTop = rect.top + 3;
  if (rootRect?.height && (handleTop < rootRect.top || handleTop + 24 > rootRect.bottom)) return false;
  // Keep the initial handle in the tab order even when the editor starts
  // below the fold. Once the page scrolls, hide blocks outside the viewport.
  return window.scrollY === 0 || (handleTop >= 0 && handleTop + 24 <= window.innerHeight);
}

function orderIdsByDoc(store: Store, ids: string[]): string[] {
  return [...ids].sort((a, b) => comparePreOrder(store, a, b));
}

/** Moves every id in `ids` (already in doc order) to land consecutively at
 * `target`, in order, as ONE undo step -- see core's `Editor.moveBlocksTo`
 * (a multi-block drag used to chain one `moveBlockTo` commit
 * per id, so undoing a 3-block move took 3 undos; batched into a single
 * transaction in core now). */
function movePreservingOrder(editor: CoreEditor, ids: string[], target: DropTarget): void {
  editor.moveBlocksTo(ids, target);
}

/** Moves focus from the handle back into the editor root, re-applying the model selection (a bare focus() may drop the
 * caret at the root's start). Skipped when focus already moved elsewhere during the drag. */
function refocusEditor(editor: CoreEditor, handle: HTMLElement): void {
  const root = editor.getRoot();
  const active = root.ownerDocument.activeElement;
  if (active !== handle && active !== root.ownerDocument.body && active !== null) return;
  const selection = editor.getState().selection;
  root.focus({ preventScroll: true });
  if (selection) editor.update((tx) => tx.setSelection(selection));
}

export function useDragHandle(): UseDragHandleResult {
  const editor = useEditor();
  const { registry, rootRef } = useEditorContext("useDragHandle");
  const readOnly = useReadOnly();
  const selectedBlock = useEditorState((state) => {
    const selection = state.selection;
    const id = selection ? (selection.type === "text" ? selection.anchor.blockId : selection.type === "block" ? selection.ids[0] : selection.tableId) : state.store.rootIds[0];
    return { id: id && state.store.records.get(id)?.type === "tableCell" ? (cellPosition(state.store, id)?.tableId ?? id) : (id ?? null), active: !!selection };
  }, (a, b) => a.id === b.id && a.active === b.active);
  const editorRef = useRef(editor);
  editorRef.current = editor;

  const [hover, setHover] = useState<{ id: string; rect: DOMRect } | null>(null);
  useEffect(() => setHover(null), [selectedBlock]);
  const [controlsVisible, setControlsVisible] = useState(true);
  const hasEnteredEditorRef = useRef(false);
  const [, setViewportVersion] = useState(0);

  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragRef = useRef(dragState);
  dragRef.current = dragState;

  const handleElRef = useRef<HTMLElement | null>(null);
  const blockIdRef = useRef<string | null>(null);
  const expanded = menuOpen(handleElRef.current);
  const visibleId = controlsVisible ? (hover?.id ?? selectedBlock.id) : null;
  const candidateBlockId = dragState?.ids[0] ?? (expanded ? blockIdRef.current : visibleId);
  const exists = useEditorState(state => !!candidateBlockId && state.store.records.has(candidateBlockId));
  const candidateRect = candidateBlockId && exists ? (editor?.getBlockRect(candidateBlockId) ?? null) : null;
  const rect = candidateRect && (dragState || expanded || blockHandleIsVisible(candidateRect, rootRef.current)) ? candidateRect : null;
  const blockId = rect ? candidateBlockId : null;
  blockIdRef.current = blockId;

  const labels = useContext(LabelsContext);
  const [announcement, setAnnouncement] = useState("");

  // Hover tracking: pointermove on the editable root, rAF-throttled. Only
  // active while NOT dragging -- once `setPointerCapture` (in onPointerDown
  // below) is engaged, subsequent pointer events land on the handle element
  // itself, not the root, so this listener naturally goes quiet mid-drag.
  // Keep the handle reachable through its gutter, but dismiss it when the
  // pointer/focus leaves the editor or the page scrolls away. A text selection
  // persists on blur, and a block selection is only cleared when focus lands
  // outside the editor and outside editor-owned UI (the handle opts out via
  // data-jul-editor-keep-selection), so selection alone cannot decide visibility.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const frame = root.parentElement ?? root;
    let raf = 0;
    function cancelPendingHover(): void {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }
    function onMove(e: PointerEvent): void {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const ed = editorRef.current;
        if (!ed || menuOpen(handleElRef.current)) return;
        const hit = ed.getBlockAtPoint(e.clientX, e.clientY);
        if (hit) {
          hasEnteredEditorRef.current = true;
          setHover(hit);
          setControlsVisible(true);
        }
      });
    }
    const isHandle = (t: EventTarget | null): boolean => t instanceof Element && !!t.closest("[data-jul-editor-drag-handle]");
    function onDocumentMove(e: PointerEvent): void {
      if (dragRef.current || menuOpen(handleElRef.current) || !hasEnteredEditorRef.current || frame.contains(e.target as Node) || isHandle(e.target)) return;
      const bounds = root!.getBoundingClientRect();
      // A short gutter connects block text to its fixed handle; pointerleave
      // on the editable root itself would dismiss the handle mid-transit.
      if (bounds.width && e.clientX >= bounds.left - HANDLE_GUTTER_PX && e.clientX <= bounds.right && e.clientY >= bounds.top && e.clientY <= bounds.bottom) return;
      cancelPendingHover();
      setHover(null);
      setControlsVisible(false);
    }
    function onFocusOrDown(e: Event): void {
      if (dragRef.current || menuOpen(handleElRef.current)) return;
      const inside = frame.contains(e.target as Node) || isHandle(e.target);
      if (inside) hasEnteredEditorRef.current = true;
      if (!hasEnteredEditorRef.current) return;
      if (!inside) {
        cancelPendingHover();
        setHover(null);
      }
      setControlsVisible(inside);
    }
    function onViewportChange(): void {
      setViewportVersion((version) => version + 1);
      if (!dragRef.current && !menuOpen(handleElRef.current)) setHover(null);
    }
    root.addEventListener("pointermove", onMove);
    document.addEventListener("pointermove", onDocumentMove);
    document.addEventListener("pointerdown", onFocusOrDown, true);
    document.addEventListener("focusin", onFocusOrDown);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      root.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointermove", onDocumentMove);
      document.removeEventListener("pointerdown", onFocusOrDown, true);
      document.removeEventListener("focusin", onFocusOrDown);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
      cancelPendingHover();
    };
  }, [editor, rootRef]);

  const pointerCleanupRef = useRef<(() => void) | null>(null);
  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const ed = editorRef.current;
    const id = blockIdRef.current;
    if (!ed || !id || e.button !== 0 || menuOpen(e.currentTarget)) return;
    e.preventDefault();
    const el = e.currentTarget;
    const pointerId = e.pointerId;
    el.setPointerCapture?.(pointerId);
    el.focus();

    const sel = ed.getState().selection;
    const ids = sel?.type === "block" && sel.ids.includes(id) ? orderIdsByDoc(ed.getState().store, sel.ids) : [id];
    const { clientX, clientY } = e;
    let started = false;

    function onMove(ev: PointerEvent): void {
      const current = editorRef.current;
      if (!current) return;
      if (!started) {
        if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) < 4) return;
        started = true;
        const initial: DragState = { mode: "pointer", ids, dropTarget: null, steps: 0 };
        dragRef.current = initial;
        setDragState(initial);
        setAnnouncement(ids.length > 1 ? labels.dragPickedUpMultiple.replace("{count}", String(ids.length)) : labels.dragPickedUp);
      }
      const store = current.getState().store;
      // Below the last block (inside the root's padding or past its bottom edge, within the text and its handle gutter)
      // the drop goes to the end of the document.
      const roots = store.rootIds;
      const lastRect = roots.length ? current.getBlockRect(roots[roots.length - 1]!) : null;
      const bounds = current.getRoot().getBoundingClientRect();
      const below = !!lastRect && ev.clientY > lastRect.bottom && ev.clientX >= bounds.left - HANDLE_GUTTER_PX && ev.clientX <= bounds.right;
      const alreadyLast = roots.slice(-ids.length).every((id) => ids.includes(id));
      const end = below && !alreadyLast ? roots.filter((id) => !ids.includes(id)).at(-1) : undefined;
      const hit = below ? null : current.getBlockAtPoint(ev.clientX, ev.clientY);
      const candidate: DropTarget | null = end ? { targetId: end, placement: "after" }
        : hit && !ids.includes(hit.id) ? computeDropTarget(hit.id, hit.rect, ev.clientX, ev.clientY) : null;
      const valid = (target: DropTarget) => ids.every((id) => resolveMoveTarget(store, registry, id, target));
      let target = candidate && valid(candidate) ? candidate : null;
      if (!target && candidate?.placement === "child" && hit) {
        const sibling = computeDropTarget(hit.id, hit.rect, hit.rect.left, ev.clientY);
        if (valid(sibling)) target = sibling;
      }
      const state = dragRef.current;
      if (!state || state.mode !== "pointer") return;
      if (state.dropTarget?.targetId === target?.targetId && state.dropTarget?.placement === target?.placement) return;
      const next = { ...state, dropTarget: target };
      dragRef.current = next; // pointerup can follow before React commits this render
      setDragState(next);
    }
    function finish(commit: boolean): void {
      if (pointerCleanupRef.current === detach) pointerCleanupRef.current = null;
      detach();
      if (el.hasPointerCapture?.(pointerId)) el.releasePointerCapture(pointerId);
      if (!started) return;
      const finalTarget = dragRef.current?.dropTarget ?? null;
      dragRef.current = null;
      setDragState(null);
      const current = editorRef.current;
      if (commit && finalTarget && current) {
        movePreservingOrder(current, ids, finalTarget);
        setAnnouncement(ids.length > 1 ? labels.dragMovedMultiple.replace("{count}", String(ids.length)) : labels.dragMoved);
        // The pointerdown focused the handle; hand focus back to the editor (on the moved block's selection) so
        // Mod+Z undoes the move and keyboard editing continues there, instead of going to the handle.
        refocusEditor(current, el);
      } else {
        setAnnouncement(labels.dragCancelled);
      }
    }
    function onUp(): void {
      finish(true);
    }
    function onCancel(): void {
      finish(false);
    }
    // Escape while the button is still held cancels the drag; the later pointerup then has no listener left.
    function onEscape(ev: KeyboardEvent): void {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      finish(false);
    }
    function detach(): void {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onCancel);
      el.ownerDocument.defaultView?.removeEventListener("keydown", onEscape, true);
    }
    pointerCleanupRef.current?.();
    pointerCleanupRef.current = detach;
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onCancel);
    el.ownerDocument.defaultView?.addEventListener("keydown", onEscape, true);
  }, [registry, labels]);
  // Unmounted mid pointer drag: drop the drag's listeners (the window keydown one would otherwise outlive the editor).
  useEffect(() => () => {
    pointerCleanupRef.current?.();
    pointerCleanupRef.current = null;
  }, []);

  const onKeyDown = useCallback((e: ReactKeyboardEvent<HTMLElement>) => {
    const ed = editorRef.current;
    const current = dragRef.current;

    if (!current && menuOpen(e.currentTarget)) return;
    if (e.key === " " || e.key === "Spacebar") {
      e.preventDefault();
      if (current?.mode === "keyboard") {
        dragRef.current = null;
        setDragState(null);
        setAnnouncement(labels.dragDropped);
        return;
      }
      const id = blockIdRef.current;
      if (!ed || !id) return;
      const sel = ed.getState().selection;
      const ids = sel?.type === "block" && sel.ids.includes(id) ? orderIdsByDoc(ed.getState().store, sel.ids) : [id];
      const next: DragState = { mode: "keyboard", ids, dropTarget: null, steps: 0 };
      dragRef.current = next;
      setDragState(next);
      setAnnouncement(`${ids.length > 1 ? labels.dragPickedUpMultiple.replace("{count}", String(ids.length)) : labels.dragPickedUp} ${labels.dragInstructions}`);
      return;
    }

    // The handle keeps focus after a click or a keyboard drop; Mod+Z / Mod+Shift+Z must still reach editor history
    // (same combos core's own keydown handles). Not mid keyboard move: Escape owns undoing those steps.
    if (!current && ed && (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) ed.commands.redo();
      else ed.commands.undo();
      return;
    }

    if (!current || current.mode !== "keyboard") return;

    if (e.key === "Enter") {
      e.preventDefault();
      dragRef.current = null;
      setDragState(null);
      setAnnouncement(labels.dragDropped);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      for (let i = 0; i < current.steps; i++) ed?.commands.undo();
      dragRef.current = null;
      setDragState(null);
      setAnnouncement(labels.dragCancelled);
      return;
    }
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && ed) {
      e.preventDefault();
      const dir = e.key === "ArrowUp" ? -1 : 1;
      if (ed.moveSelectedBlocks(current.ids, dir)) {
        const next: DragState = { ...current, steps: current.steps + 1 };
        dragRef.current = next;
        setDragState(next);
        setAnnouncement((next.steps === 1 ? labels.dragMovedStep : labels.dragMovedSteps).replace("{count}", String(next.steps)));
      }
    }
  }, [labels]);

  // A keyboard move re-renders the block, and a host that renders the handle conditionally (on rect) replaces it. The
  // replacement is a new element, so focus (and the Space/Arrow flow) would be lost; remember that the focused handle
  // went away mid keyboard move and focus the next handle that mounts.
  const refocusRef = useRef(false);
  const handleRef = useCallback((el: HTMLElement | null) => {
    const prev = handleElRef.current;
    if (!el) {
      if (prev && prev.ownerDocument.activeElement === prev && dragRef.current?.mode === "keyboard") refocusRef.current = true;
      handleElRef.current = null;
      return;
    }
    handleElRef.current = el;
    if (refocusRef.current) {
      refocusRef.current = false;
      if (dragRef.current?.mode === "keyboard") el.focus();
    }
  }, []);
  // The move ended (drop/cancel) before a replacement mounted: nothing to restore.
  useEffect(() => { if (!dragState) refocusRef.current = false; }, [dragState]);

  const getHandleProps = useCallback(
    (): DragHandleProps => ({
      tabIndex: 0,
      role: "button",
      "aria-roledescription": labels.dragHandle ?? "drag handle",
      "aria-pressed": dragState !== null,
      onPointerDown,
      onKeyDown,
      ref: handleRef,
      "data-jul-editor-keep-selection": "",
      "data-jul-editor-drag-handle": "",
    }),
    [dragState, onPointerDown, onKeyDown, handleRef, labels.dragHandle],
  );

  const dropTarget = dragState?.dropTarget ?? null;

  const targetRect = dropTarget ? editor?.getBlockRect(dropTarget.targetId) : null;
  const indicatorRect: DragIndicatorRect | null = targetRect && dropTarget ? computeIndicatorRect(targetRect, dropTarget.placement) : null;

  // Read-only: no handle is anchored and nothing can be dragged (moveBlockTo is refused anyway).
  if (readOnly) return { blockId: null, rect: null, dragging: false, dropTarget: null, dropIndicatorRect: null, announcement: "", getHandleProps };

  return {
    blockId,
    rect,
    dragging: dragState !== null,
    dropTarget,
    dropIndicatorRect: indicatorRect,
    announcement,
    getHandleProps,
  };
}
