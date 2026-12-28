import { normalizeProps } from "../../model/canonical.js";
import { CURRENT_VERSION } from "../../model/migrate.js";
import type { Registry } from "../../model/schema.js";
import type { Block, Doc } from "../../model/types.js";
import type { BlockRecord, Store } from "../types.js";

// ---- tree <-> store --------------------------------------------------------
/** Flattens a Doc into a Store. Assumes the Doc is already schema-normalized
 * (fromJSON/normalizeDoc); this only re-derives BlockRecord.props' default-prop
 * omission so the store keeps the same invariant if a caller hands it raw JSON. */
export function fromDoc(doc: Doc, registry: Registry): Store {
  const records = new Map<string, BlockRecord>();
  function visit(block: Block, parentId: string | null) {
    const spec = registry.blocks.get(block.type);
    const rec: BlockRecord = {
      id: block.id,
      type: block.type,
      props: normalizeProps(block.props, spec?.props ?? {}),
      childIds: (block.children ?? []).map((c) => c.id),
      parentId,
    };
    if (block.content !== undefined) rec.content = block.content;
    records.set(block.id, rec);
    for (const c of block.children ?? []) visit(c, block.id);
  }
  for (const b of doc.blocks) visit(b, null);
  return { records, rootIds: doc.blocks.map((b) => b.id) };
}

// Module-level cache: BlockRecord identity == subtree identity,
// so a single WeakMap keyed by record object is safe to share across every
// toDoc call and every Store version -- an unchanged record is the literal
// same object across commits, a changed one (or any of its ancestors) is a
// fresh object and therefore a guaranteed cache miss.
const defaultBlockCache = new WeakMap<BlockRecord, Block>();

/** Builds a tree-shaped Doc from a Store. Unchanged subtrees (same BlockRecord
 * object as a previous call) reuse the exact same Block object. */
export function toDoc(store: Store, version: number = CURRENT_VERSION, cache: WeakMap<BlockRecord, Block> = defaultBlockCache): Doc {
  function build(id: string): Block {
    const rec = store.records.get(id)!;
    const cached = cache.get(rec);
    if (cached) return cached;
    const block: Block = { id: rec.id, type: rec.type, props: rec.props };
    if (rec.content !== undefined) block.content = rec.content;
    if (rec.childIds.length) block.children = rec.childIds.map(build);
    cache.set(rec, block);
    return block;
  }
  return { version, blocks: store.rootIds.map(build) };
}

/** Same as a single toDoc node, but uncached -- used to snapshot a subtree
 * (e.g. for an Op's inverse, or before a structural rewrite) without disturbing
 * the shared toDoc cache. */
export function recordToBlock(store: Store, id: string): Block {
  const rec = store.records.get(id);
  if (!rec) throw new Error(`store: unknown block id "${id}"`);
  const block: Block = { id: rec.id, type: rec.type, props: rec.props };
  if (rec.content !== undefined) block.content = rec.content;
  if (rec.childIds.length) block.children = rec.childIds.map((c) => recordToBlock(store, c));
  return block;
}

/** Flattens a Block subtree (e.g. one being inserted) into BlockRecords rooted
 * at `parentId`. Trusts the caller's props/content are already normalized. */
export function flattenBlockRecords(block: Block, parentId: string | null): Map<string, BlockRecord> {
  const out = new Map<string, BlockRecord>();
  function visit(b: Block, p: string | null) {
    const rec: BlockRecord = { id: b.id, type: b.type, props: b.props, childIds: (b.children ?? []).map((c) => c.id), parentId: p };
    if (b.content !== undefined) rec.content = b.content;
    out.set(b.id, rec);
    for (const c of b.children ?? []) visit(c, b.id);
  }
  visit(block, parentId);
  return out;
}

export function collectSubtreeIds(store: Store, id: string): string[] {
  const out: string[] = [];
  function visit(cur: string) {
    out.push(cur);
    for (const c of store.records.get(cur)?.childIds ?? []) visit(c);
  }
  visit(id);
  return out;
}

// ---- commit (path-copy) ----------------------------------------------------
/** Applies a batch of record changes (new value, or `null` to delete) and
 * path-copies every ancestor up to the root, returning the new
 * Store plus the set of ids whose record identity changed (the touched
 * block(s) + their ancestor chain -- NOT unrelated siblings). */
export function commitPatch(
  store: Store,
  updated: Map<string, BlockRecord | null>,
  rootIds: string[] = store.rootIds,
): { store: Store; changedIds: Set<string> } {
  // `new Map(store.records)` is a full O(n) copy per commit (measured
  // ~0.2ms at 5000 records, ~2.2ms at 50000). Upgrade path if that
  // ever shows up in profiling: a 2-tier overlay map (only when > ~20k blocks).
  const next = new Map(store.records);
  const changedIds = new Set<string>();
  for (const [id, rec] of updated) {
    changedIds.add(id);
    if (rec === null) next.delete(id);
    else next.set(id, rec);
  }
  for (const id of [...updated.keys()]) {
    const rec = updated.get(id);
    let parentId: string | null = rec === null ? (store.records.get(id)?.parentId ?? null) : rec!.parentId;
    while (parentId !== null && !changedIds.has(parentId)) {
      const anc = next.get(parentId);
      if (!anc) break;
      next.set(parentId, { ...anc });
      changedIds.add(parentId);
      parentId = anc.parentId;
    }
  }
  return { store: { records: next, rootIds }, changedIds };
}
