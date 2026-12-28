import type { ChildrenKind, Registry } from "../schema.js";
import type { Block } from "../types.js";
import { admit, endsWithoutCursorSlot, normalizeCodeContent, normalizeInline } from "./inline.js";
import { normalizeProps, sanitizeBlockProps } from "./sanitize.js";
import { padTableRows } from "./table-repair.js";

interface NormResult {
  block: Block;
  /** This block's own children rejected by its schema; the caller must place
   * them as this block's following siblings (re-testing them there). */
  overflow: Block[];
}

function normalizeBlockDeep(raw: Block, registry: Registry): NormResult {
  const spec = registry.blocks.get(raw.type);
  if (!spec) {
    // Unknown type: preserve opaquely. We don't know its constraints, so we
    // don't repair its subtree structurally -- just pass it through.
    return { block: { ...raw }, overflow: [] };
  }

  const props = sanitizeBlockProps(raw.type, normalizeProps(raw.props, spec.props));
  const block: Block = { id: raw.id, type: raw.type, props };

  if (spec.content === "inline") {
    block.content = normalizeInline(raw.content, registry);
  } else if (spec.content === "code") {
    block.content = normalizeCodeContent(raw.content ?? []);
  }
  // content omitted entirely when spec.content === 'none'

  let overflow: Block[] = [];
  if (spec.children === "none") {
    if (raw.children && raw.children.length) {
      // Nothing is allowed to nest here at all -- everything bubbles up.
      // a child that ISN'T even admissible under a permissive
      // "any" policy (e.g. a stray tableRow, parent-constrained to "table")
      // lands in that inner call's own `overflow`, not `kept` -- it must
      // still bubble up too, or it's silently discarded instead of reaching
      // repairRootOrphans/the next real parent up.
      const { kept, overflow: rejected } = normalizeList(raw.children, raw.type, "any", registry);
      overflow = [...kept, ...rejected];
    }
  } else {
    const { kept, overflow: childOverflow } = normalizeList(raw.children ?? [], raw.type, spec.children, registry);
    if (kept.length) block.children = raw.type === "table" ? padTableRows(kept, registry) : kept;
    overflow = childOverflow;
  }

  return { block, overflow };
}

export function normalizeList(
  rawList: Block[],
  containerType: string | null,
  containerChildren: ChildrenKind,
  registry: Registry,
): { kept: Block[]; overflow: Block[] } {
  const kept: Block[] = [];
  const overflow: Block[] = [];
  for (const raw of rawList) {
    const spec = registry.blocks.get(raw.type);
    const { block, overflow: childOverflow } = normalizeBlockDeep(raw, registry);
    const ok = !spec || admit(raw.type, spec, containerType, containerChildren);
    if (ok) {
      kept.push(block);
      for (const co of childOverflow) {
        const coSpec = registry.blocks.get(co.type);
        if (!coSpec || admit(co.type, coSpec, containerType, containerChildren)) kept.push(co);
        else overflow.push(co);
      }
    } else {
      overflow.push(block, ...childOverflow);
    }
  }
  return { kept, overflow };
}

/** Normalizes a single block deeply (props/content/children). Cross-boundary
 * lifting needs sibling-list context, so use `normalizeDoc` for full repair;
 * this is the per-block piece it's built from. */
export function normalizeBlock(block: Block, registry: Registry): Block {
  return normalizeBlockDeep(block, registry).block;
}

export function isVoidBlock(block: Block, registry: Registry): boolean {
  const spec = registry.blocks.get(block.type);
  if (!spec) return false;
  return endsWithoutCursorSlot(spec);
}
