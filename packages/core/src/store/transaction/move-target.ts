// Resolves a drag-handle drop into a concrete (parentId, index) for a moveBlock op.
import type { Registry } from "../../model/schema.js";
import { ancestorChain, canAdmit, containerInfo, siblingsOf } from "../store.js";
import type { Store } from "../types.js";
import type { MoveBlockTarget } from "./types.js";

/** Resolves a drag-handle drop into a concrete (newParentId, index) for
 * the existing `moveBlock` op, or null when the move must be rejected --
 * dropping a block onto itself, into its own descendant (which would orphan
 * a whole subtree into a cycle), or into a container its schema doesn't
 * admit (e.g. nesting under a codeBlock, whose `children` is 'none'). Pure
 * (takes `store` explicitly) so it can resolve against either a live
 * EditorState.store (a single move) or a transaction's own running store
 * mid-batch (moveBlocksTo, view/editor.ts). */
export function resolveMoveTarget(store: Store, registry: Registry, id: string, target: MoveBlockTarget): { parentId: string | null; index: number } | null {
  if (id === target.targetId) return null;
  const rec = store.records.get(id);
  if (!rec || !store.records.has(target.targetId)) return null;
  if (ancestorChain(store, target.targetId).includes(id)) return null; // target is id itself or one of its descendants

  let parentId: string | null;
  let index: number;
  if (target.placement === "child") {
    parentId = target.targetId;
    index = store.records.get(parentId)!.childIds.filter((c) => c !== id).length; // append as its last child
  } else {
    const { parentId: pId, siblings } = siblingsOf(store, target.targetId);
    parentId = pId;
    const without = siblings.filter((s) => s !== id);
    const at = without.indexOf(target.targetId);
    index = target.placement === "before" ? at : at + 1;
  }

  const container = containerInfo(store, parentId, registry);
  if (!canAdmit(registry, rec.type, container.type, container.children)) return null;
  return { parentId, index };
}
