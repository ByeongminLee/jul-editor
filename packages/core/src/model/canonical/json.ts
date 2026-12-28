import type { Registry } from "../schema.js";
import type { Block, Inline, Json, TextInline } from "../types.js";

/** Sorted-key, undefined-omitting JSON stringify. Two logically-equal values
 * (different key order, different `undefined` presence) produce identical output. */
export function canonicalStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortValue);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      const val = (v as Record<string, unknown>)[k];
      if (val === undefined) continue;
      out[k] = sortValue(val);
    }
    return out;
  }
  return v;
}

export function deepEqual(a: unknown, b: unknown): boolean {
  return canonicalStringify(a) === canonicalStringify(b);
}

// `GenericInline.type` is `string`, so a plain `inl.type === "text"` check
// doesn't exclude GenericInline from the narrowed type (its type COULD be
// "text" as far as the type checker knows). An explicit type guard does.
export function isText(inl: Inline): inl is TextInline {
  return inl.type === "text";
}

/** Reads a prop, falling back to the block spec's default when absent. */
export function getProp<T extends Json = Json>(block: Block, key: string, registry: Registry): T | undefined {
  if (block.props && Object.prototype.hasOwnProperty.call(block.props, key) && block.props[key] !== undefined) {
    return block.props[key] as T;
  }
  const spec = registry.blocks.get(block.type);
  return spec?.props[key] as T | undefined;
}
