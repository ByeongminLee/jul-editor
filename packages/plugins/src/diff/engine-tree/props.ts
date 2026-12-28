import { canonicalStringify, getProp } from "@jul-editor/core";
import type { Block, Registry } from "@jul-editor/core";
import type { PropChange } from "./types.js";

export function diffProps(oldBlock: Block, newBlock: Block, registry: Registry): PropChange[] {
  const oldSpec = registry.blocks.get(oldBlock.type);
  const newSpec = registry.blocks.get(newBlock.type);
  const keys = new Set<string>();
  if (oldSpec) for (const k of Object.keys(oldSpec.props)) keys.add(k);
  if (newSpec) for (const k of Object.keys(newSpec.props)) keys.add(k);
  for (const k of Object.keys(oldBlock.props ?? {})) keys.add(k);
  for (const k of Object.keys(newBlock.props ?? {})) keys.add(k);

  const out: PropChange[] = [];
  for (const key of keys) {
    const before = getProp(oldBlock, key, registry);
    const after = getProp(newBlock, key, registry);
    if (canonicalStringify(before) !== canonicalStringify(after)) out.push({ key, before, after });
  }
  return out;
}
