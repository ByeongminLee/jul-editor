import type { Registry } from "../../model/schema.js";
import { canAdmit, containerInfo, siblingsOf } from "../store.js";
import type { Op, Store } from "../types.js";
import { moveBlockOp } from "./ops.js";

// ---- indent / outdent (Notion behavior) -------------------------------------

export function buildIndentOps(store: Store, id: string, registry: Registry): Op[] {
  const rec = store.records.get(id);
  if (!rec) return [];
  if (registry.blocks.get(rec.type)?.indentable === false) return [];
  const { siblings, index } = siblingsOf(store, id);
  if (index <= 0) return [];
  const prevId = siblings[index - 1]!;
  const prevRec = store.records.get(prevId)!;
  const container = containerInfo(store, prevId, registry);
  if (!canAdmit(registry, rec.type, container.type, container.children)) return [];
  return [moveBlockOp(id, prevId, prevRec.childIds.length)];
}

export function buildOutdentOps(store: Store, id: string, registry: Registry): Op[] {
  const rec = store.records.get(id);
  if (!rec) return [];
  if (registry.blocks.get(rec.type)?.indentable === false) return [];
  const { parentId, siblings, index } = siblingsOf(store, id);
  if (parentId === null) return [];
  const { parentId: grandParentId, index: parentIndex } = siblingsOf(store, parentId);
  const container = containerInfo(store, grandParentId, registry);
  if (!canAdmit(registry, rec.type, container.type, container.children)) return [];
  const ops: Op[] = [moveBlockOp(id, grandParentId, parentIndex + 1)];
  // `id`'s own following siblings are normally adopted as ITS children
  // (Notion outdent) -- but `id` may not admit them at all (e.g. outdenting a
  // nested codeBlock/divider, children:'none') -- refused ones land as
  // following siblings of `id` at its NEW (post-outdent) position instead,
  // never silently nested where they'd vanish from every render/export.
  const idSpec = registry.blocks.get(rec.type);
  let childIdx = rec.childIds.length;
  let sibIdx = parentIndex + 2; // right after id's own new position
  let promote = false;
  for (const sibId of siblings.slice(index + 1)) {
    const sibType = store.records.get(sibId)?.type ?? "";
    if (!promote && canAdmit(registry, sibType, rec.type, idSpec?.children ?? "none")) ops.push(moveBlockOp(sibId, id, childIdx++));
    else {
      promote = true;
      if (!canAdmit(registry, sibType, container.type, container.children)) return [];
      ops.push(moveBlockOp(sibId, grandParentId, sibIdx++));
    }
  }
  return ops;
}
