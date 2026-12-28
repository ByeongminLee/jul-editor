import type { DiffNode } from "./types.js";

/** Places new-order children ids into a final list, splicing true-delete ids
 * back in among their still-existing old siblings: a
 * deleted id goes right after the nearest *earlier* old sibling that is
 * still a child of this same parent in the new tree, or at the front if
 * none is. Ids that simply moved to a different parent are neither in
 * `newIds` nor `deleteIds` here -- they're rendered once, under their new
 * parent, elsewhere in the tree. */
export function placeChildren(
  oldIds: string[],
  newIds: string[],
  deleteIds: Set<string>,
  nodesById: Map<string, DiffNode>,
  buildDelete: (id: string) => DiffNode | null,
): DiffNode[] {
  const stillHere = new Set(newIds);
  const deletesByAnchor = new Map<string | null, string[]>();
  let anchor: string | null = null;
  for (const id of oldIds) {
    if (stillHere.has(id)) {
      anchor = id;
    } else if (deleteIds.has(id)) {
      const bucket = deletesByAnchor.get(anchor);
      if (bucket) bucket.push(id);
      else deletesByAnchor.set(anchor, [id]);
    }
  }

  const out: DiffNode[] = [];
  for (const id of deletesByAnchor.get(null) ?? []) {
    const n = buildDelete(id);
    if (n) out.push(n);
  }
  for (const id of newIds) {
    out.push(nodesById.get(id)!);
    for (const dId of deletesByAnchor.get(id) ?? []) {
      const n = buildDelete(dId);
      if (n) out.push(n);
    }
  }
  return out;
}
