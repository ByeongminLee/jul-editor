import { normalizeCodeContent } from "../../model/canonical.js";
import { isText, normalizeInline } from "../../model/canonical.js";
import { newId } from "../../model/id.js";
import type { Registry } from "../../model/schema.js";
import type { Block, Inline } from "../../model/types.js";
import { contentLength, nearestIsolatingAncestor, siblingsOf, sliceContent } from "../store.js";
import type { Op, Point, Store } from "../types.js";
import { replaceContentOp } from "./ops.js";
import { splitProps } from "./shared.js";

// ---- paste/drop fragment insertion -------------------------------
// Inserts a fragment (an array of top-level Blocks already decoded by
// clipboard/fromHTML/fromMarkdown, with their own fresh ids) at a COLLAPSED
// point. Called by transaction.ts's `pasteFragment` against whatever `store`
// its own closure currently holds (i.e. already post-delete when the caller
// replaced a non-collapsed selection first) -- this function itself never
// deletes anything, only inserts. Returns the ops plus the resulting caret,
// since only this function knows the synthesized tail block's id.

/** Plain-text flatten of a fragment's own content AND nested children,
 * recursively, blocks/levels joined by '\n' -- used only for a codeBlock
 * paste target (content:'code' has no marks/mentions of its own). */
function flattenFragmentToText(fragment: Block[]): string {
  function walk(b: Block): string {
    const own = normalizeCodeContent(b.content ?? [])[0]?.text ?? "";
    const kids = (b.children ?? []).map(walk).filter(Boolean).join("\n");
    return kids ? (own ? `${own}\n${kids}` : kids) : own;
  }
  return fragment.map(walk).filter(Boolean).join("\n");
}

/** Inline-preserving flatten (marks/mentions kept) for a tableCell (or any
 * other isolating content:'inline' block) paste target, which has no notion
 * of nested blocks of its own -- every block/level in the fragment becomes
 * one run of inline content, separated by a single space. */
function flattenFragmentToInline(fragment: Block[]): Inline[] {
  const out: Inline[] = [];
  function walk(b: Block): void {
    const content = b.content ?? [];
    if (content.length > 0) {
      if (out.length > 0) out.push({ type: "text", text: " " });
      out.push(...content);
    }
    for (const child of b.children ?? []) walk(child);
  }
  for (const b of fragment) walk(b);
  return out;
}

export interface PasteFragmentResult {
  ops: Op[];
  caret: Point;
}

export function buildInsertFragmentOps(store: Store, registry: Registry, point: Point, fragment: Block[]): PasteFragmentResult {
  if (fragment.length === 0) return { ops: [], caret: point };
  const rec = store.records.get(point.blockId);
  if (!rec) return { ops: [], caret: point };
  const spec = registry.blocks.get(rec.type);
  const len = contentLength(rec.content);

  // codeBlock (or any content:'code' target): plain text only, no marks, no
  // nested blocks -- the fragment's own structure is irrelevant here.
  if (spec?.content === "code") {
    const text = flattenFragmentToText(fragment);
    if (!text) return { ops: [], caret: point };
    return {
      ops: [replaceContentOp(point.blockId, point.offset, point.offset, [{ type: "text", text }])],
      caret: { blockId: point.blockId, offset: point.offset + text.length },
    };
  }

  // A tableCell (or any other isolating content:'inline' block, e.g. cells hold
  // inline content only): flatten every block/level down to one inline run.
  if (nearestIsolatingAncestor(store, point.blockId, registry) === point.blockId) {
    const inline = flattenFragmentToInline(fragment);
    if (inline.length === 0) return { ops: [], caret: point };
    return {
      ops: [replaceContentOp(point.blockId, point.offset, point.offset, inline)],
      caret: { blockId: point.blockId, offset: point.offset + inline.reduce((n, i) => n + (isText(i) ? i.text.length : 1), 0) },
    };
  }

  const { parentId, index } = siblingsOf(store, point.blockId);
  const originalTailContent = sliceContent(rec.content ?? [], point.offset, len);
  const originalChildIds = rec.childIds;
  const allowsChildren = spec?.children !== "none";

  if (fragment.length === 1) {
    const only = fragment[0]!;
    const onlySpec = registry.blocks.get(only.type);
    if (onlySpec && onlySpec.content === "none") {
      // A single content-less (void) fragment block has nothing to merge
      // inline on either side -- split point.blockId at the caret (exactly
      // like Enter) and insert the void block in the gap.
      const ops: Op[] = [];
      if (point.offset < len) ops.push(replaceContentOp(point.blockId, point.offset, len, []));
      ops.push({ type: "insertBlock", parentId, index: index + 1, block: only });
      const backId = newId();
      ops.push({ type: "insertBlock", parentId, index: index + 2, block: { id: backId, type: rec.type, props: splitProps(rec.props), content: [] } });
      if (originalTailContent.length > 0) ops.push(replaceContentOp(backId, 0, 0, originalTailContent));
      let i = 0;
      for (const childId of originalChildIds) ops.push({ type: "moveBlock", id: childId, newParentId: backId, index: i++ });
      return { ops, caret: { blockId: backId, offset: 0 } };
    }
    // Single text-content fragment block: its inline content merges directly
    // into the current block at the caret (marks preserved); its own nested
    // children (if any) become new leading children of the current block.
    const ops: Op[] = [];
    const content = only.content ?? [];
    if (content.length > 0) ops.push(replaceContentOp(point.blockId, point.offset, point.offset, content));
    if (allowsChildren && (only.children ?? []).length > 0) {
      let i = 0;
      for (const child of only.children!) ops.push({ type: "insertBlock", parentId: point.blockId, index: i++, block: child });
    }
    const inserted = content.reduce((n, i) => n + (isText(i) ? i.text.length : 1), 0);
    return { ops, caret: { blockId: point.blockId, offset: point.offset + inserted } };
  }

  // Multi-block fragment: split point.blockId at the caret (Enter-like). The
  // first fragment block's inline content merges into the HEAD (point.blockId
  // itself, unchanged id) -- but only when it actually HAS an inline content
  // slot (content !== undefined); a content-less (void, e.g. an image) first
  // block can't merge anything, so it's inserted as its own sibling instead
  // (falls into `middle` below) rather than silently dropped. Symmetrically,
  // the last fragment block's inline content merges into a fresh TAIL block
  // (reusing the last fragment block's own id/type, extended with
  // point.blockId's original tail content/children) only when IT has content;
  // otherwise the original tail becomes its own fresh block (a plain split,
  // like Enter) and the void last block is inserted as a sibling too. Every
  // block strictly between the merged head/tail is inserted as its own
  // sibling either way (Notion/ProseMirror convention).
  const first = fragment[0]!;
  const last = fragment[fragment.length - 1]!;
  const firstMerges = first.content !== undefined;
  const lastMerges = last.content !== undefined;
  const middle = fragment.slice(firstMerges ? 1 : 0, fragment.length - (lastMerges ? 1 : 0));

  const ops: Op[] = [];
  if (point.offset < len) ops.push(replaceContentOp(point.blockId, point.offset, len, []));
  if (firstMerges) {
    if ((first.content ?? []).length > 0) ops.push(replaceContentOp(point.blockId, point.offset, point.offset, first.content ?? []));
    if (allowsChildren && (first.children ?? []).length > 0) {
      let i = 0;
      for (const child of first.children!) ops.push({ type: "insertBlock", parentId: point.blockId, index: i++, block: child });
    }
  }
  let insertIdx = index + 1;
  for (const b of middle) ops.push({ type: "insertBlock", parentId, index: insertIdx++, block: b });

  if (lastMerges) {
    const tailBlock: Block = {
      id: last.id,
      type: last.type,
      props: last.props,
      // insertBlock (unlike replaceContent) never runs normalizeInline itself
      // (ops.ts's opInsertBlock stores a block's content as given) -- normalize
      // here so adjacent equal-marks runs merge the same way a same-block
      // paste (which DOES go through replaceContent) already does.
      content: normalizeInline([...(last.content ?? []), ...originalTailContent], registry),
    };
    if (last.children?.length) tailBlock.children = last.children;
    ops.push({ type: "insertBlock", parentId, index: insertIdx, block: tailBlock });
    let j = (last.children ?? []).length;
    for (const childId of originalChildIds) ops.push({ type: "moveBlock", id: childId, newParentId: last.id, index: j++ });
    return { ops, caret: { blockId: last.id, offset: contentLength(last.content) } };
  }

  const backId = newId();
  ops.push({ type: "insertBlock", parentId, index: insertIdx, block: { id: backId, type: rec.type, props: rec.props, content: originalTailContent } });
  let j = 0;
  for (const childId of originalChildIds) ops.push({ type: "moveBlock", id: childId, newParentId: backId, index: j++ });
  return { ops, caret: { blockId: backId, offset: 0 } };
}
