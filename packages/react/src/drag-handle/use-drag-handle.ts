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
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useEditor, useEditorState, useReadOnly } from "../hooks.js";
import { LabelsContext, useEditorContext } from "../context.js";
import { dropIndicatorRect as computeIndicatorRect } from "./drop-target.js";
import type { DragHandleProps, DragIndicatorRect, DragState, UseDragHandleResult } from "./types.js";
import { HANDLE_GUTTER_PX, blockHandleIsVisible, dragIdsFor, menuOpen, movePreservingOrder, pointerDropTarget, refocusEditor, selectedHandleBlock } from "./helpers.js";

export type { DropTarget, MoveBlockPlacement } from "./drop-target.js";
export type { DragHandleProps, DragIndicatorRect, UseDragHandleResult } from "./types.js";

export function useDragHandle(): UseDragHandleResult {
  const editor = useEditor();
  const { registry, rootRef } = useEditorContext("useDragHandle");
  const readOnly = useReadOnly();
  const selectedBlock = useEditorState(selectedHandleBlock, (a, b) => a.id === b.id && a.active === b.active);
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

    const ids = dragIdsFor(ed, id);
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
      const target = pointerDropTarget(current, registry, ids, ev.clientX, ev.clientY);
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
      const ids = dragIdsFor(ed, id);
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
