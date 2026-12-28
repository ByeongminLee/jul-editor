import { newId } from "../id.js";
import type { Registry } from "../schema.js";
import type { Block, Doc } from "../types.js";
import { isVoidBlock, normalizeList } from "./block.js";
import { padTableRows } from "./table-repair.js";

// normalizeList's admit() check already keeps a parent-constrained
// block (tableRow/tableCell) OUT of `kept` at the root -- it lands in
// `overflow` instead, which normalizeDoc used to append AS-IS, leaving a
// structurally invalid doc (validateDoc: parent-violation). Repairs each
// orphan into something root-legal instead of merely relocating it: a bare
// tableCell becomes a paragraph carrying its own content; one or more
// consecutive bare tableRows are wrapped together in a single fresh table.
function repairRootOrphans(blocks: Block[], registry: Registry): Block[] {
  const out: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.type === "tableCell") {
      out.push({ id: b.id, type: "paragraph", props: {}, content: b.content ?? [] });
      continue;
    }
    if (b.type === "tableRow") {
      const rows: Block[] = [b];
      while (blocks[i + 1]?.type === "tableRow") rows.push(blocks[++i]!);
      out.push({ id: newId(), type: "table", props: {}, children: padTableRows(rows, registry) });
      continue;
    }
    out.push(b);
  }
  return out;
}

/** Normalizes an entire doc: schema defaults, mark ordering, structural
 * repair (table padding, disallowed-child lifting, trailing paragraph).
 * Idempotent: normalizeDoc(normalizeDoc(doc, r), r) deep-equals normalizeDoc(doc, r). */
export function normalizeDoc(doc: Doc, registry: Registry): Doc {
  const { kept, overflow } = normalizeList(doc.blocks, null, "any", registry);
  // Root has no further parent to bubble into -- append overflow rather than lose content.
  let blocks = repairRootOrphans(kept.concat(overflow), registry);
  if (blocks.length === 0 || isVoidBlock(blocks[blocks.length - 1]!, registry)) {
    blocks = [...blocks, { id: newId(), type: "paragraph", props: {}, content: [] }];
  }
  return { version: doc.version, blocks };
}
