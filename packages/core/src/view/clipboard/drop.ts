import { decodeClipboard } from "../../clipboard";
import type { ClipboardDeps, InsertFragmentFn, InsertionTarget } from "./types.js";
import { BLOCK_ATTR, ID_ATTR, closestBlockId } from "../dom.js";
import { pointFromDOM } from "../selection.js";

// Drop handling for the clipboard (see clipboard.ts): resolving the drop target and inserting the dropped content. Factory over the attachClipboard closure.
export interface DropCtx extends Pick<ClipboardDeps, "root" | "registry" | "runDispatch"> {
  insertFragmentAndUploads: InsertFragmentFn;
}

export function createDropHandlers(ctx: DropCtx) {
  const { root, registry, runDispatch, insertFragmentAndUploads } = ctx;

  /** Resolves a drop's client (x, y) to either a model Point (dropped right
   * on top of some text -- becomes a collapsed `text` selection to replace)
   * or the id of the nearest block to insert after (dropped in the gap
   * between/around blocks, or on a void). caretRangeFromPoint is Chromium/
   * WebKit; caretPositionFromPoint (Firefox) is the standard equivalent --
   * both are absent from the DOM lib's default types, so this reads them
   * dynamically rather than widening every caller's Document type. */
  function dropTarget(x: number, y: number): InsertionTarget | null {
    const doc = root.ownerDocument;
    const docAny = doc as unknown as {
      caretRangeFromPoint?(x: number, y: number): Range | null;
      caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
    };
    let range: Range | null = null;
    if (typeof docAny.caretRangeFromPoint === "function") {
      range = docAny.caretRangeFromPoint(x, y);
    } else if (typeof docAny.caretPositionFromPoint === "function") {
      const pos = docAny.caretPositionFromPoint(x, y);
      if (pos) {
        range = doc.createRange();
        range.setStart(pos.offsetNode, pos.offset);
      }
    }
    if (range) {
      const point = pointFromDOM(root, range.startContainer, range.startOffset);
      if (point) return { at: { type: "text", anchor: point, focus: point } };
    }
    const el = doc.elementFromPoint?.(x, y);
    const blockId = el && closestBlockId(el, root);
    if (blockId) return {afterBlockId: blockId};
    // Editor padding is a valid file-drop target too. Use the nearest root block.
    let nearest: Element | undefined;
    let distance = Infinity;
    for (const child of root.children) {
      if (!child.hasAttribute(BLOCK_ATTR)) continue;
      const rect = child.getBoundingClientRect();
      const next = Math.max(rect.top - y, y - rect.bottom, 0);
      if (next < distance) { nearest = child; distance = next; }
    }
    const id = nearest?.getAttribute(ID_ATTR);
    return id ? {afterBlockId: id} : null;
  }

  /** A drop landing on a void's own interactive UI (e.g. an alt-text
   * <input>) should behave like an ordinary drop on that control, not
   * trigger our insertion pipeline -- everything else (including the void's
   * own non-interactive surface) is a legitimate drop target (
   * "between blocks" commonly means "on the nearest block", and in a
   * headless, zero-margin layout that's very often a void). */
  function isInteractiveTarget(target: EventTarget | null): boolean {
    return target instanceof Element && !!target.closest("input, textarea, select, button");
  }

  function onDragOver(e: DragEvent): void {
    if (isInteractiveTarget(e.target)) return;
    e.preventDefault(); // required for `drop` to fire at all
  }

  function onDrop(e: DragEvent): void {
    if (isInteractiveTarget(e.target)) return;
    const dt = e.dataTransfer;
    if (!dt) return;
    e.preventDefault();
    const target = dropTarget(e.clientX, e.clientY);
    if (!target) return;
    if ("at" in target) runDispatch((tx) => tx.setSelection(target.at)); // selection-only: never pushed to history (mergeInfo)
    const { doc, pendingUploads, files } = decodeClipboard(dt, { registry });
    insertFragmentAndUploads(target, doc, pendingUploads, files);
  }

  return { onDragOver, onDrop };
}
