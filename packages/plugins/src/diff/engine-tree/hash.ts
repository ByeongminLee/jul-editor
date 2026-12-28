import { cyrb53, getProp, normalizeInline } from "@jul-editor/core";
import type { Block, Inline, Registry, TextInline } from "@jul-editor/core";

// Same narrowing issue canonical.ts works around: GenericInline.type is
// `string`, so a plain `inl.type === "text"` check doesn't exclude it (its
// type COULD be "text" as far as the checker knows) -- an explicit guard does.
export function isTextInline(inl: Inline): inl is TextInline {
  return inl.type === "text";
}

// Cyrb53 is a 53-bit hash (see model/hash.ts). At document scale
// (thousands of blocks) collisions are practically impossible, but a
// collision here means the diff *silently* treats a changed subtree as
// unchanged (the whole point of the hash-equality skip in step 3/6). If this
// ever needs to be adversary-proof, swap the hash in `effectiveSelfHash`/
// `subtreeHash` for a cryptographic one (e.g. SHA-256 truncated) -- do not
// try to widen cyrb53 itself.

/** Chained-hash walk of a canonical (sorted-key, undefined-omitting) JSON
 * value: same equivalence as `canonicalStringify` + `cyrb53`, but folds each
 * primitive straight into a running hash (via cyrb53's own seed param)
 * instead of first rebuilding a fully sorted copy and serializing it to one
 * big string -- on 5000-block docs this is the difference between the diff
 * fitting its perf budget and not (see decisions.md). Order-sensitive (array
 * order and sorted-key order both matter), which is exactly what hashing a
 * canonical form needs. */
function hashValue(v: unknown, seed: number): number {
  // Every primitive is hashed with a type tag prefix (so e.g. the number
  // 100, the string "100", and a string that happens to read "n:100" never
  // fold to the same running hash), and arrays/objects get an explicit end
  // marker (so e.g. [1,[2]] and [1,2] -- which would otherwise chain the same
  // sequence of cyrb53 calls up to a point -- diverge instead of colliding).
  if (v === undefined) return cyrb53("u:", seed);
  if (v === null) return cyrb53("z:", seed);
  if (typeof v === "string") return cyrb53("s:" + v, seed);
  if (typeof v === "number") return cyrb53("n:" + String(v), seed);
  if (typeof v === "boolean") return cyrb53("b:" + String(v), seed);
  if (Array.isArray(v)) {
    let h = cyrb53("[", seed);
    for (const item of v) h = hashValue(item, h);
    return cyrb53("]", h);
  }
  const obj = v as Record<string, unknown>;
  let h = cyrb53("{", seed);
  for (const key of Object.keys(obj).sort()) {
    const val = obj[key];
    if (val === undefined) continue;
    h = cyrb53(key, h);
    h = hashValue(val, h);
  }
  return cyrb53("}", h);
}

function hashInlineContent(inlines: Inline[], seed: number): number {
  let h = cyrb53("[", seed);
  for (const inl of inlines) {
    if (!isTextInline(inl)) {
      h = hashValue(inl, h);
      continue;
    }
    // normalizeInline emits text keys in this fixed shape; avoid sorting
    // thousands of tiny objects while preserving hashValue's key order.
    h = cyrb53("{", h);
    if (inl.marks !== undefined) {
      h = cyrb53("marks", h);
      h = hashValue(inl.marks, h);
    }
    h = cyrb53("text", h);
    h = hashValue(inl.text, h);
    h = cyrb53("type", h);
    h = hashValue("text", h);
    h = cyrb53("}", h);
  }
  return cyrb53("]", h);
}

/** Effective (default-prop-resolved) props hash, over every prop name either
 * side's schema declares or the block itself sets -- so "explicit default"
 * and "omitted" hash identically. Skips materializing the resolved-props
 * object (unlike `getProp` callers elsewhere) since only the hash is needed
 * here. */
function hashEffectiveProps(block: Block, registry: Registry, seed: number): number {
  const spec = registry.blocks.get(block.type);
  const defaultKeys = spec ? Object.keys(spec.props) : [];
  const ownKeys = Object.keys(block.props ?? {});
  if (!defaultKeys.length && !ownKeys.length) return cyrb53("{", seed);
  const keys = new Set<string>([...defaultKeys, ...ownKeys]);
  let h = cyrb53("{", seed);
  for (const key of [...keys].sort()) {
    const v = getProp(block, key, registry);
    if (v === undefined) continue;
    h = cyrb53(key, h);
    h = hashValue(v, h);
  }
  return h;
}

/** Self-hash (id/children excluded, like `blockSelfHash`) but default-prop-
 * and mark-order-aware, so "explicit default" vs "omitted" and reordered
 * marks never register as a modify. Computed straight off the raw block
 * (no tree copy) so the WeakMap cache below can key on store-identity-stable
 * Block objects -- see the module doc comment, step 1. */
function effectiveSelfHash(block: Block, registry: Registry): number {
  let h = cyrb53(block.type, 0);
  h = hashEffectiveProps(block, registry, h);
  h = block.content ? hashInlineContent(normalizeInline(block.content, registry), h) : hashValue(undefined, h);
  return h;
}

const selfHashCache = new WeakMap<Registry, WeakMap<Block, number>>();
const subtreeHashCache = new WeakMap<Registry, WeakMap<Block, number>>();
const subtreeSizeCache = new WeakMap<Block, number>();

// selfHash is cached separately from subtreeHash (both keyed by the same
// Block, but requested independently -- buildMatchedNode needs the bare
// selfHash to decide modify-vs-same, subtreeHash needs it too to fold
// children in) so it's computed at most once per block per registry.
function cacheFor(cache: WeakMap<Registry, WeakMap<Block, number>>, registry: Registry): WeakMap<Block, number> {
  let blocks = cache.get(registry);
  if (!blocks) cache.set(registry, (blocks = new WeakMap<Block, number>()));
  return blocks;
}

export function getSelfHash(block: Block, registry: Registry): number {
  const cache = cacheFor(selfHashCache, registry);
  const cached = cache.get(block);
  if (cached !== undefined) return cached;
  const h = effectiveSelfHash(block, registry);
  cache.set(block, h);
  return h;
}

export function subtreeHash(block: Block, registry: Registry): number {
  const cache = cacheFor(subtreeHashCache, registry);
  const cached = cache.get(block);
  if (cached !== undefined) return cached;
  let h = getSelfHash(block, registry);
  for (const child of block.children ?? []) {
    h = cyrb53(child.id, h);
    h = cyrb53(String(subtreeHash(child, registry)), h);
  }
  cache.set(block, h);
  return h;
}

export function subtreeSize(block: Block): number {
  const cached = subtreeSizeCache.get(block);
  if (cached !== undefined) return cached;
  let size = 1;
  for (const c of block.children ?? []) size += subtreeSize(c);
  subtreeSizeCache.set(block, size);
  return size;
}
