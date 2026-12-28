import { newId } from "../../model/id.js";
import type { ClipboardDeps, InsertionTarget } from "./types.js";
import type { Block, Doc } from "../../model/types.js";
import type { Selection } from "../../store/types.js";
import { contentLength, siblingsOf } from "../../store/store.js";
import type { PendingUpload } from "../../clipboard";
import { dataUrlToFile } from "../upload.js";
import type { UploadRegistry } from "../upload.js";

// Insertion of pasted/dropped fragments and files into the doc (see clipboard.ts). Factory over the attachClipboard closure.
export interface InsertCtx extends Pick<ClipboardDeps, "registry" | "getState" | "runDispatch" | "onUpload"> {
  deps: ClipboardDeps;
  uploadRegistry: UploadRegistry;
  stageUpload: (blockId: string, file: File) => void;
  rehostExternalImagesIn: (fragment: Doc) => void;
}

export function createInsertHandlers(ctx: InsertCtx) {
  const { deps, registry, getState, runDispatch, onUpload, uploadRegistry, stageUpload, rehostExternalImagesIn } = ctx;

  function insertFiles(files: File[]): string[] {
    const before = new Set(getState().store.records.keys());
    const state = getState();
    const lastId = state.store.rootIds.at(-1);
    const target: InsertionTarget | undefined = state.selection ? {at: state.selection} : lastId ? {afterBlockId: lastId} : undefined;
    if (!target) return [];
    insertFragmentAndUploads(target, {version: 1, blocks: []}, [], files);
    return [...getState().store.records.keys()].filter(id => !before.has(id) && uploadRegistry.getFile(id));
  }

  /** Notion-style: a paste whose caret sits in an EMPTY text block
   * (paragraph, list item, quote, heading...) and whose first block is a
   * non-paragraph type different from the target's (heading, list item,
   * quote, code, divider...) REPLACES that block with the fragment, instead
   * of pasteFragment's merge (which would pour the first block's inline
   * content into the target and silently lose its type -- a pasted "# Title"
   * would land as plain "Title", or as a bullet in an empty bullet). Non-empty
   * targets, same-type and paragraph-first fragments keep the merge
   * behaviour, and so does a parent-restricted target (a table cell can't be
   * replaced by a heading). The caret ends at the end of the last pasted
   * block; if that block has no inline content slot (divider, table, image) a
   * fresh empty paragraph follows it so the caret has somewhere to live. */
  function replaceEmptyParagraph(at: Selection, blocks: Block[]): boolean {
    if (at.type !== "text" || at.anchor.blockId !== at.focus.blockId || at.anchor.offset !== at.focus.offset) return false;
    const first = blocks[0];
    if (!first || first.type === "paragraph") return false;
    const store = getState().store;
    const id = at.anchor.blockId;
    const rec = store.records.get(id);
    if (!rec || (rec.content ?? []).length > 0 || rec.childIds.length > 0 || rec.type === first.type) return false;
    const recSpec = registry.blocks.get(rec.type);
    if (recSpec?.content !== "inline" || recSpec.parent) return false;
    const { parentId, index } = siblingsOf(store, id);
    const last = blocks[blocks.length - 1]!;
    const lastHoldsCaret = registry.blocks.get(last.type)?.content === "inline";
    const tail: Block | null = lastHoldsCaret ? null : { id: newId(), type: "paragraph", props: {} };
    runDispatch((tx) => {
      let t = tx.removeBlock(id);
      [...blocks, ...(tail ? [tail] : [])].forEach((block, i) => {
        t = t.insertBlock(parentId, index + i, block);
      });
      const caret = tail ? { blockId: tail.id, offset: 0 } : { blockId: last.id, offset: contentLength(last.content) };
      return t.setSelection({ type: "text", anchor: caret, focus: caret });
    });
    return true;
  }

  function insertBlocksAt(target: InsertionTarget, blocks: Block[]): void {
    if (blocks.length === 0) return;
    if ("at" in target) {
      if (replaceEmptyParagraph(target.at, blocks)) return;
      runDispatch((tx) => tx.pasteFragment(target.at, blocks));
      return;
    }
    const store = getState().store;
    if (!store.records.has(target.afterBlockId)) return;
    const { parentId, index } = siblingsOf(store, target.afterBlockId);
    runDispatch((tx) => {
      let t = tx;
      blocks.forEach((block, i) => {
        t = t.insertBlock(parentId, index + 1 + i, block);
      });
      return t;
    });
  }

  /** A lone image-file paste/drop with no accompanying text/html still runs
   * through decodeClipboard's plain-text fallback (empty string -> one empty
   * paragraph "fragment") -- that synthetic block is a no-op to actually
   * insert (an empty single-paragraph fragment merges zero inline content,
   * see buildInsertFragmentOps), so treating it as "the fragment" here would
   * leave `cursor` pointing at a block id that was never really inserted. */
  function isEffectivelyEmpty(fragment: Doc): boolean {
    if (fragment.blocks.length === 0) return true;
    if (fragment.blocks.length > 1) return false;
    const only = fragment.blocks[0]!;
    return only.type === "paragraph" && (only.content ?? []).length === 0 && !only.children?.length;
  }

  /** Inserts `fragment` (if meaningfully non-empty) at `target`, then handles
   * every image the paste/drop also brought along: real Files (a direct
   * image-file paste/drop, e.g. a straight screenshot copy) each become their
   * own new image block + upload; `pendingUploads` are `data:` images that
   * fromHTML already turned into empty-src image blocks AT THEIR OWN
   * (preserved) id, so their upload just needs to be kicked off now that
   * they're actually in the doc. Every insertion after the first targets
   * "after whatever was just inserted", so a paste/drop that brought along
   * BOTH a fragment and loose image files ends up in a sensible reading order
   * instead of every image landing at the exact same original spot. */
  function insertFragmentAndUploads(target: InsertionTarget, fragment: Doc, pendingUploads: PendingUpload[], files: File[]): void {
    let cursor = target;
    if (!isEffectivelyEmpty(fragment)) {
      insertBlocksAt(cursor, fragment.blocks);
      rehostExternalImagesIn(fragment);
      const last = fragment.blocks[fragment.blocks.length - 1]!;
      cursor = { afterBlockId: last.id };
    }
    for (const file of files) {
      if (!onUpload && deps.uploadMode !== "deferred") continue;
      const block: Block | null = file.type.startsWith("image/")
        ? { id: newId(), type: "image", props: { src: "", alt: file.name } }
        : deps.createFileBlock?.(file) ?? null;
      if (!block) continue;
      insertBlocksAt(cursor, [block]);
      if (!getState().store.records.has(block.id)) continue;
      cursor = { afterBlockId: block.id };
      stageUpload(block.id, file);
    }
    for (const pending of pendingUploads) {
      if (!onUpload && deps.uploadMode !== "deferred") continue;
      const file = dataUrlToFile(pending.dataUrl);
      if (file) stageUpload(pending.blockId, file);
    }
  }

  return { insertFiles, insertFragmentAndUploads };
}
