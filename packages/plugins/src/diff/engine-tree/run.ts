import type { Block, Doc, Registry } from "@jul-editor/core";
import type { DiffNode, DiffStats, DiffTree, NodeInfo } from "./types.js";
import { computeLIS } from "./lis.js";
import { diffProps } from "./props.js";
import { diffInline } from "./inline.js";
import { placeChildren } from "./place.js";
import { getSelfHash, subtreeHash, subtreeSize } from "./hash.js";

function indexTree(blocks: Block[], parentId: string | null, map: Map<string, NodeInfo>): void {
  blocks.forEach((block, index) => {
    map.set(block.id, { block, parentId, index });
    if (block.children) indexTree(block.children, block.id, map);
  });
}

export function runDiff(before: Doc, after: Doc, registry: Registry, detail: boolean): DiffTree {
  const oldMap = new Map<string, NodeInfo>();
  const newMap = new Map<string, NodeInfo>();
  indexTree(before.blocks, null, oldMap);
  indexTree(after.blocks, null, newMap);

  const stats: DiffStats = { inserted: 0, deleted: 0, modified: 0, moved: 0, unchanged: 0 };

  // A newly-inserted parent's own children are walked here directly
  // (never through diffChildrenOf, since diffChildrenOf only recurses into a
  // MATCHED node) -- so without this check, a block that already existed
  // elsewhere in the old tree and simply moved under this new parent would
  // get reported as a second, fresh `insert` instead of the single `move` it
  // actually is.
  function buildInsertNode(id: string): DiffNode {
    const info = newMap.get(id)!;
    if (oldMap.has(id)) {
      const oi = oldMap.get(id)!;
      return buildMatchedNode(id, { parentId: oi.parentId, index: oi.index });
    }
    const block = info.block;
    stats.inserted++;
    return {
      status: "insert",
      id,
      type: block.type,
      children: (block.children ?? []).map((c) => buildInsertNode(c.id)),
    };
  }

  // Symmetric fix for a deleted parent's children -- a child
  // that still exists elsewhere in the new tree is reported once, as a move,
  // by whichever new parent's diffChildrenOf actually owns it; skip it here
  // (return null) instead of ALSO emitting a delete for the same id.
  function buildDeleteNode(id: string): DiffNode | null {
    const block = oldMap.get(id)!.block;
    if (newMap.has(id)) return null;
    stats.deleted++;
    return {
      status: "delete",
      id,
      type: block.type,
      children: (block.children ?? []).map((c) => buildDeleteNode(c.id)).filter((n): n is DiffNode => n !== null),
    };
  }

  function buildMatchedNode(id: string, moveFrom?: { parentId: string | null; index: number }): DiffNode {
    const oldBlock = oldMap.get(id)!.block;
    const newBlock = newMap.get(id)!.block;
    // Cold clones usually have identical leaves; native JSON skips
    // normalization and hashing, while unequal serializations take the canonical path.
    const leaf = !oldBlock.children?.length && !newBlock.children?.length;
    const sameLeaf = leaf && (oldBlock === newBlock || JSON.stringify(oldBlock) === JSON.stringify(newBlock));
    const contentChanged = !sameLeaf && getSelfHash(oldBlock, registry) !== getSelfHash(newBlock, registry);
    const status: DiffNode["status"] = moveFrom ? "move" : contentChanged ? "modify" : "same";
    stats[status === "move" ? "moved" : status === "modify" ? "modified" : "unchanged"]++;

    const node: DiffNode = { status, id, type: newBlock.type, children: [] };
    if (moveFrom) node.from = moveFrom;
    if (oldBlock.type !== newBlock.type) {
      node.before = oldBlock.type;
      node.after = newBlock.type;
    }

    if (detail && contentChanged) {
      const props = diffProps(oldBlock, newBlock, registry);
      if (props.length) node.props = props;
      if (oldBlock.content !== undefined || newBlock.content !== undefined) {
        const inlineDiff = diffInline(oldBlock.content, newBlock.content, registry);
        node.inline = inlineDiff.ops;
        if (inlineDiff.formatChanged) {
          node.formatChanged = true;
          if (inlineDiff.formatRanges) node.formatRanges = inlineDiff.formatRanges;
        }
      }
    }

    // A leaf's subtree hash is its self hash; skip two hash-cache walks.
    if (leaf) {
      if (!contentChanged) node.collapsed = true;
    } else if (subtreeHash(oldBlock, registry) === subtreeHash(newBlock, registry)) {
      node.collapsed = true;
      const size = subtreeSize(newBlock);
      if (size > 1) stats.unchanged += size - 1;
    } else {
      node.children = diffChildrenOf(id);
    }
    return node;
  }

  function diffChildrenOf(containerId: string | null): DiffNode[] {
    const oldKids = containerId === null ? before.blocks : (oldMap.get(containerId)?.block.children ?? []);
    const newKids = containerId === null ? after.blocks : (newMap.get(containerId)?.block.children ?? []);
    const oldIds = oldKids.map((b) => b.id);
    const newIds = newKids.map((b) => b.id);

    // LIS candidates: ids that stayed under this exact parent on both sides.
    const candidatePositions: number[] = [];
    const candidateOldIndex: number[] = [];
    newIds.forEach((id, i) => {
      const oi = oldMap.get(id);
      if (oi && oi.parentId === containerId) {
        candidatePositions.push(i);
        candidateOldIndex.push(oi.index);
      }
    });
    const kept = new Set<number>();
    for (const pos of computeLIS(candidateOldIndex)) kept.add(candidatePositions[pos]!);

    const nodesById = new Map<string, DiffNode>();
    newIds.forEach((id, i) => {
      if (!oldMap.has(id)) {
        nodesById.set(id, buildInsertNode(id));
        return;
      }
      const oi = oldMap.get(id)!;
      const reparented = oi.parentId !== containerId;
      const reordered = !reparented && !kept.has(i);
      const moveFrom = reparented || reordered ? { parentId: oi.parentId, index: oi.index } : undefined;
      nodesById.set(id, buildMatchedNode(id, moveFrom));
    });

    const deleteIds = new Set(oldIds.filter((id) => !newMap.has(id)));
    return placeChildren(oldIds, newIds, deleteIds, nodesById, buildDeleteNode);
  }

  const root = diffChildrenOf(null);
  return { root, stats };
}
