// Git-like document diff. DOM-free (must run in plain node).
//
// Algorithm:
// 1. Resolve default-prop/mark-order equivalence per side (so two docs that
//    differ only by "explicit default prop" vs "omitted" or mark ordering
//    diff as identical) -- see `effectiveSelfHash` below for why this is done
//    per-block via getProp/normalizeInline instead of calling the model's
//    `normalizeDoc` up front: normalizeDoc always allocates fresh Block
//    objects, which would defeat the WeakMap identity cache in step 2 even
//    when the store hands us the *same* Block references across two diffs.
// 2. Build id -> {block, parentId, index} maps for both trees. Subtree hash
//    (Merkle: selfHash + children subtree hashes) is memoized per Block
//    object via a module-level WeakMap -- Block objects from the store are
//    identity-stable, so repeated diffs of mostly-same docs (e.g. adjacent
//    history entries) are fast because most subtrees hit the cache.
// 3. Classify: id in both trees with different parentId => move (reparent).
//    Within a parent, among ids present in both under the same parent,
//    compute the LIS (O(n log n)) over old indices in new order -- ids in
//    the LIS are untouched, the rest => move (reorder). Only-in-new =>
//    insert. Only-in-old (and not present anywhere else in the new tree,
//    i.e. not a move) => delete. Same id + selfHash differs => modify. If
//    subtree hash is equal, the whole subtree is skipped (no descent).
// 4. Modify detail: inline content flattened to text (mentions/generic
//    inlines as U+FFFC) and diffed with the character diff engine (engine/); props diffed as
//    {key, before, after}[] using getProp (effective, default-aware) values;
//    type changes reported via before/after.
// 5. Output is a DiffTree in NEW document order; deleted nodes are placed
//    among their still-existing old siblings (after the nearest earlier old
//    sibling that still exists under the same parent).
// 6. `diffStats`/`summarize` are convenience wrappers.

import type { Doc, Registry } from "@jul-editor/core";
import type { DiffStats, DiffTree } from "./engine-tree/types.js";
import { runDiff } from "./engine-tree/run.js";
export type { DiffNode, DiffStats, DiffTree, InlineOp, PropChange } from "./engine-tree/types.js";

/** Diffs two documents into a DiffTree in NEW document order. Both docs
 * should already be store-normalized; see the module doc comment for why
 * this doesn't call `normalizeDoc` itself (it would break the WeakMap
 * identity cache that makes repeated diffs of mostly-shared docs fast).
 * Treat docs and a registry as immutable after use; create a new registry
 * object when changing schema defaults. */
export function diffDocs(before: Doc, after: Doc, registry: Registry): DiffTree {
  return runDiff(before, after, registry, true);
}

/** Same classification as `diffDocs` but skips building per-node prop/inline
 * detail -- useful when only the summary counts are needed (e.g. an edition
 * list row). */
export function diffStats(before: Doc, after: Doc, registry: Registry): DiffStats {
  return runDiff(before, after, registry, false).stats;
}

export function summarize(tree: DiffTree): string {
  const { inserted, deleted, modified, moved, unchanged } = tree.stats;
  return `${inserted} inserted, ${deleted} deleted, ${modified} modified, ${moved} moved, ${unchanged} unchanged`;
}
