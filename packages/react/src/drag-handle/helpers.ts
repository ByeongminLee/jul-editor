import type { Editor as CoreEditor, EditorState, Registry, Store } from "@jul-editor/core";
import { cellPosition, comparePreOrder, resolveMoveTarget } from "@jul-editor/core";
import { computeDropTarget } from "./drop-target.js";
import type { DropTarget } from "./drop-target.js";

/** How far left of the text the fixed handle's gutter reaches. */
export const HANDLE_GUTTER_PX = 64;

export function menuOpen(handle: HTMLElement | null): boolean {
  return handle?.getAttribute("aria-expanded") === "true";
}

export function blockHandleIsVisible(rect: DOMRect, root: HTMLElement | null): boolean {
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

export function orderIdsByDoc(store: Store, ids: string[]): string[] {
  return [...ids].sort((a, b) => comparePreOrder(store, a, b));
}

/** Moves every id in `ids` (already in doc order) to land consecutively at
 * `target`, in order, as ONE undo step -- see core's `Editor.moveBlocksTo`
 * (a multi-block drag used to chain one `moveBlockTo` commit
 * per id, so undoing a 3-block move took 3 undos; batched into a single
 * transaction in core now). */
export function movePreservingOrder(editor: CoreEditor, ids: string[], target: DropTarget): void {
  editor.moveBlocksTo(ids, target);
}

/** Moves focus from the handle back into the editor root, re-applying the model selection (a bare focus() may drop the
 * caret at the root's start). Skipped when focus already moved elsewhere during the drag. */
export function refocusEditor(editor: CoreEditor, handle: HTMLElement): void {
  const root = editor.getRoot();
  const active = root.ownerDocument.activeElement;
  if (active !== handle && active !== root.ownerDocument.body && active !== null) return;
  const selection = editor.getState().selection;
  root.focus({ preventScroll: true });
  if (selection) editor.update((tx) => tx.setSelection(selection));
}

/** Ids to drag for a pick-up on `id`: the whole block selection (in doc order) when `id` is part of it, else just `id`. */
export function dragIdsFor(editor: CoreEditor, id: string): string[] {
  const sel = editor.getState().selection;
  return sel?.type === "block" && sel.ids.includes(id) ? orderIdsByDoc(editor.getState().store, sel.ids) : [id];
}

/** Drop target under the pointer for `ids` (null when nothing valid is hovered). Falls back to a sibling slot at the
 * hit block's left edge when the pointer sits on a child slot the moving ids cannot enter. */
export function pointerDropTarget(editor: CoreEditor, registry: Registry, ids: string[], x: number, y: number): DropTarget | null {
  const store = editor.getState().store;
  // Below the last block (inside the root's padding or past its bottom edge, within the text and its handle gutter)
  // the drop goes to the end of the document.
  const roots = store.rootIds;
  const lastRect = roots.length ? editor.getBlockRect(roots[roots.length - 1]!) : null;
  const bounds = editor.getRoot().getBoundingClientRect();
  const below = !!lastRect && y > lastRect.bottom && x >= bounds.left - HANDLE_GUTTER_PX && x <= bounds.right;
  const alreadyLast = roots.slice(-ids.length).every((id) => ids.includes(id));
  const end = below && !alreadyLast ? roots.filter((id) => !ids.includes(id)).at(-1) : undefined;
  const hit = below ? null : editor.getBlockAtPoint(x, y);
  const candidate: DropTarget | null = end ? { targetId: end, placement: "after" }
    : hit && !ids.includes(hit.id) ? computeDropTarget(hit.id, hit.rect, x, y) : null;
  const valid = (target: DropTarget) => ids.every((id) => resolveMoveTarget(store, registry, id, target));
  let target = candidate && valid(candidate) ? candidate : null;
  if (!target && candidate?.placement === "child" && hit) {
    const sibling = computeDropTarget(hit.id, hit.rect, hit.rect.left, y);
    if (valid(sibling)) target = sibling;
  }
  return target;
}

/** The block the handle anchors to when nothing is hovered: the selection's block (a cell maps to its table), else the first root block. */
export function selectedHandleBlock(state: EditorState): { id: string | null; active: boolean } {
  const selection = state.selection;
  const id = selection ? (selection.type === "text" ? selection.anchor.blockId : selection.type === "block" ? selection.ids[0] : selection.tableId) : state.store.rootIds[0];
  return { id: id && state.store.records.get(id)?.type === "tableCell" ? (cellPosition(state.store, id)?.tableId ?? id) : (id ?? null), active: !!selection };
}
