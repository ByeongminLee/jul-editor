// Shared helpers of the interaction handlers: the dispatch wrapper, block-tree queries, composition
// sync and DOM selection reads. Moved verbatim out of attachInteraction (view/interaction.ts).

import type { Registry } from "../../model/schema.js";
import type { EditorState, Point, Selection, Store } from "../../store/types.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import { nextBlockInPreOrder, orderPoints, prevBlockInPreOrder } from "../../store/store.js";
import type { ComposeRef } from "../ime.js";
import { syncBlockFromDOM } from "../ime.js";
import { isVoidSpec } from "../render.js";
import type { BlockEls } from "../render.js";
import { pointFromDOM, promoteSelection, readDOMSelection } from "../selection.js";
import type { Extensions } from "../interaction.js";
import { collapsed } from "./selection-compare.js";

export interface CoreHelpersCtx {
  root: HTMLElement;
  registry: Registry;
  blockEls: Map<string, BlockEls>;
  compose: ComposeRef;
  extensions: Extensions;
  getState: () => EditorState;
  /** The view's own dispatch (deps.runDispatch); runDispatch wraps it with suggestion notification. */
  baseRunDispatch: (build: (tx: Transaction) => Transaction) => TransactionResult;
}

export function createCoreHelpers(ctx: CoreHelpersCtx) {
  const { root, registry, blockEls, compose, extensions, getState, baseRunDispatch } = ctx;

  // Every dispatch (typing, deleting, IME absorb, selection-only) re-evaluates
  // every registered suggestion against the CURRENT selection/text -- this is
  // also how a suggestion's query updates mid-IME-composition
  // (syncBlockFromDOM's own dispatch, below, routes through here too).
  function runDispatch(build: (tx: Transaction) => Transaction, typedChar?: string): TransactionResult {
    const result = baseRunDispatch(build);
    extensions.suggestions.notifyTextChange(typedChar);
    return result;
  }

  function isVoidBlock(id: string): boolean {
    const rec = getState().store.records.get(id);
    return !!rec && isVoidSpec(registry.blocks.get(rec.type));
  }

  /** Inside a closed toggle, whose children are not shown. */
  function isHidden(store: Store, id: string): boolean {
    for (let p = store.records.get(id)?.parentId; p; p = store.records.get(p)?.parentId) {
      const rec = store.records.get(p);
      if (rec?.type !== "toggle") continue;
      const open = blockEls.get(p)?.wrapper.getAttribute("data-jul-editor-open");
      if (open === null || open === undefined ? rec.props.open !== true : open !== "true") return true;
    }
    return false;
  }

  /** The next (dir=1) or previous block in document order that is actually shown. */
  function visibleNeighbor(store: Store, id: string, dir: 1 | -1): string | null {
    let cur = dir === 1 ? nextBlockInPreOrder(store, id) : prevBlockInPreOrder(store, id);
    while (cur && isHidden(store, cur)) cur = dir === 1 ? nextBlockInPreOrder(store, cur) : prevBlockInPreOrder(store, cur);
    return cur;
  }

  /** flags the NEXT dispatch as a typing-burst candidate for history's
   * merge window (createEditor's `dispatch` consumes+resets this one-shot
   * flag -- see Extensions.mergeIntent's own doc comment). Call immediately
   * before the `runDispatch` for an actual character insert/delete; never
   * for a mark toggle, paste, input-rule/suggestion conversion, or any other
   * structural edit. */
  function markTyping(): void {
    if (extensions.mergeIntent) extensions.mergeIntent.current = true;
  }

  /** a block-selection command (delete/type-replace/Enter) must never
   * act directly on an id that's pinned to a specific container (tableRow/
   * tableCell/column -- the registry `parent` rule) -- Escape's own
   * spannedTopBlocks (onEscape) or a drag across two columns can otherwise
   * hand one straight through, letting Backspace/typing/Enter tear a single
   * cell out of its row or drop a paragraph where only a tableRow may live.
   * Lifts `id` to the nearest ancestor with no `parent` restriction.
   *
   * An isolating block that is NOT parent-restricted (a table, a columns
   * block) is a whole, self-contained unit: when it is itself one of the
   * selected ids (Select All, a drag from a table cell into the next block)
   * it is admissible as-is and the command replaces the whole structure.
   * Reaching one only by LIFTING is admissible only when `allowLiftIntoIsolating`
   * (the selection spans several of its restricted children, e.g. a drag
   * across two columns selects the columns block); a single lifted id (Escape
   * with the caret inside one cell) returns null so the caller refuses the
   * command rather than destroy the whole table from inside one cell. */
  function admissibleUnit(store: Store, id: string, allowLiftIntoIsolating: boolean): string | null {
    let cur: string | null = id;
    while (cur !== null) {
      const rec = store.records.get(cur);
      if (!rec) return null;
      const spec = registry.blocks.get(rec.type);
      if (!spec?.parent) return cur !== id && spec?.isolating && !allowLiftIntoIsolating ? null : cur;
      cur = rec.parentId;
    }
    return null;
  }

  /** `admissibleUnit` over every id, deduped in order; null (refuse the whole
   * command) when ANY id has no admissible ancestor at all. */
  function admissibleUnits(store: Store, ids: string[]): string[] | null {
    const out: string[] = [];
    for (const id of ids) {
      const lifted = admissibleUnit(store, id, ids.length > 1);
      if (lifted === null) return null;
      if (!out.includes(lifted)) out.push(lifted);
    }
    return out;
  }

  function sync(blockId: string | null): void {
    markTyping(); // IME/absorbed composition text is a typing burst too
    syncBlockFromDOM(blockId, { root, registry, blockEls, getState, runDispatch, compose });
  }

  function flushComposition(): void {
    if (compose.id && !compose.active) {
      sync(compose.id);
      compose.id = null;
      compose.overrideMarks = null;
      compose.startContent = null;
      compose.startOffset = null;
    }
  }

  function targetRangesSelection(e: InputEvent): Selection | null {
    const ranges = e.getTargetRanges?.();
    if (!ranges || ranges.length === 0) return null;
    const r = ranges[0]!;
    const anchor = pointFromDOM(root, r.startContainer, r.startOffset);
    const focus = pointFromDOM(root, r.endContainer, r.endOffset);
    if (!anchor || !focus) return null;
    return { type: "text", anchor, focus };
  }

  function currentSelection(e?: InputEvent): Selection | null {
    const target = e ? targetRangesSelection(e) : null;
    const dom = readDOMSelection(root);
    // A COLLAPSED target range is just "where the caret is", and the live
    // DOM selection is authoritative for that. Chromium can hand back a
    // stale/canonicalized one right after we moved the caret ourselves: a
    // key typed with no delay after Enter reported offset 0 of the block
    // AFTER the new empty paragraph (whose only child is a <br>) while the
    // DOM caret sat correctly inside it, so the text landed in the wrong
    // block. A non-collapsed target range (spellcheck/autocorrect replacing
    // a word, a deletion's own extent) stays the source of truth.
    const raw = target?.type === "text" && dom?.type === "text" && collapsed(target) && collapsed(dom) ? dom : (target ?? dom);
    return raw ? promoteSelection(getState().store, registry, raw) : raw;
  }

  function preOrderStart(a: Point, b: Point): Point {
    return orderPoints(getState().store, a, b)[0]; // offset order within one block (backward drags)
  }

  return { runDispatch, isVoidBlock, visibleNeighbor, markTyping, admissibleUnits, sync, flushComposition, targetRangesSelection, currentSelection, preOrderStart };
}
