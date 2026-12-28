import type { Registry } from "../../model/schema.js";
import type { Json } from "../../model/types.js";
import type { Op, Store } from "../types.js";

// ---- setBlockType -------------------------------------------------------------

/** The blocks of `ids` a block-type change applies to: text blocks only (retyping a void would drop
 * its data), minus anything hidden inside a closed toggle. */
export function blockTypeTargets(store: Store, registry: Registry, ids: string[]): string[] {
  return ids.filter((id) => {
    const rec = store.records.get(id);
    const content = rec && registry.blocks.get(rec.type)?.content;
    if (!rec || (content !== "inline" && content !== "code")) return false;
    for (let parent = rec.parentId; parent; parent = store.records.get(parent)?.parentId ?? null) {
      const ancestor = store.records.get(parent);
      if (ancestor?.type === "toggle" && ancestor.props.open !== true) return false;
    }
    return true;
  });
}

export function buildSetBlockTypeOps(ids: string[], blockType: string, props?: Record<string, Json>): Op[] {
  return ids.map((id) => ({ type: "setType", id, blockType, props }));
}
