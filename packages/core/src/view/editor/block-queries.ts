// Block-level read queries for the editor facade: the block under a viewport point, the effective type
// of the selection, and the cached getActiveMarks / getBlockType readers.

import { getProp } from "../../model/canonical.js";
import type { Registry } from "../../model/schema.js";
import type { Json, Mark } from "../../model/types.js";
import { blockTypeTargets } from "../../store/edits.js";
import type { BlockRecord, EditorState } from "../../store/types.js";
import { BLOCK_ATTR, TYPE_ATTR } from "../dom.js";
import { activeMarks, textSelectionBlockIds } from "../marks.js";
import type { MarksRef } from "../marks.js";
import type { View } from "../types.js";
import type { BlockTypeInfo } from "./types.js";

/** The block wrapper nearest a point inside the editor canvas. Table
 * internals resolve up to their enclosing table. */
export function blockElementAt(element: HTMLElement, x: number, y: number): HTMLElement | null {
  const doc = element.ownerDocument;
  const hit = doc.elementFromPoint?.(x, y) ?? null;
  let el = hit?.closest(`[${BLOCK_ATTR}]`) as HTMLElement | null;
  if (el && element.contains(el)) {
    while (el && (el.getAttribute(TYPE_ATTR) === "tableRow" || el.getAttribute(TYPE_ATTR) === "tableCell")) {
      el = el.parentElement?.closest(`[${BLOCK_ATTR}]`) as HTMLElement | null;
    }
    return el;
  }
  const canvas = element.getBoundingClientRect();
  if (x < canvas.left || x > canvas.right || y < canvas.top || y > canvas.bottom) return null;
  // A pointer over editor padding has no block under elementFromPoint;
  // scan rendered blocks only on that fallback path, upgrade if large-doc drag profiling needs it.
  let nearest: HTMLElement | null = null;
  let distance = Infinity;
  for (const candidate of element.querySelectorAll<HTMLElement>(`[${BLOCK_ATTR}]`)) {
    if (candidate.getAttribute(TYPE_ATTR) === "tableRow" || candidate.getAttribute(TYPE_ATTR) === "tableCell") continue;
    const rect = candidate.getBoundingClientRect();
    if (rect.height === 0) continue;
    const next = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
    if (next <= distance) {
      nearest = candidate;
      distance = next;
    }
  }
  return nearest;
}

function effectiveProps(rec: BlockRecord, registry: Registry): Record<string, Json> {
  const spec = registry.blocks.get(rec.type);
  const out: Record<string, Json> = {};
  for (const key of Object.keys(spec?.props ?? {})) out[key] = getProp({ id: rec.id, type: rec.type, props: rec.props }, key, registry) as Json;
  return out;
}

function getBlockTypeUncached(state: EditorState, registry: Registry): BlockTypeInfo | null {
  const sel = state.selection;
  if (!sel) return null;
  if (sel.type === "cells") return sel.tableId ? { type: "tableCell", props: {} } : null; // every cell is always this type
  const all = sel.type === "block" ? sel.ids : textSelectionBlockIds(state.store, sel);
  // Judge by the blocks commands.setBlockType would change, so a void inside the range never
  // makes the result "mixed"; a selection of only voids still reports its own type.
  const targets = blockTypeTargets(state.store, registry, all);
  const ids = targets.length ? targets : all;
  const recs = ids.map((id) => state.store.records.get(id)).filter((r): r is BlockRecord => !!r);
  if (recs.length === 0) return null;
  const first = { type: recs[0]!.type, props: effectiveProps(recs[0]!, registry) };
  const same = recs.every((r) => r.type === first.type && JSON.stringify(effectiveProps(r, registry)) === JSON.stringify(first.props));
  return same ? first : null;
}

/** Factory for the cached readers. Each cache is keyed on the (immutable) state object, so a plain keystroke
 * that changes nothing still hands back the same reference. */
export function createQueryCache(deps: { getView: () => View; registry: Registry; marksRef: MarksRef }): { getActiveMarks: () => Mark[]; getBlockType: () => BlockTypeInfo | null } {
  const { getView, registry, marksRef } = deps;
  // getActiveMarks/getBlockType are natural things to poll from a React
  // selector (useSyncExternalStore-style) after every commit, including a
  // plain keystroke that changes nothing about either -- a fresh array/object
  // literal every call would make ANY naive reference-equality consumer
  // (Object.is, the common default) re-render every keystroke even though
  // nothing it cares about changed. Cache-by-JSON-key so an unchanged result
  // is the exact same reference back.
  //
  // On top of that, every toolbar button polls these after each commit, so
  // the scan + stringify is skipped entirely while the (immutable) state
  // object and the stored-marks array (always replaced, never mutated) are
  // the same references as on the previous call.
  let marksCache: { key: string; value: Mark[]; state: EditorState; stored: Mark[] | null } | null = null;
  let blockTypeCache: { key: string; value: BlockTypeInfo | null; state: EditorState } | null = null;

  function getActiveMarksCached(): Mark[] {
    const state = getView().getState();
    if (marksCache && marksCache.state === state && marksCache.stored === marksRef.stored) return marksCache.value;
    const value = activeMarks(state, marksRef, registry);
    const key = JSON.stringify(value);
    if (!marksCache || marksCache.key !== key) marksCache = { key, value, state, stored: marksRef.stored };
    else {
      marksCache.state = state;
      marksCache.stored = marksRef.stored;
    }
    return marksCache.value;
  }

  function getBlockTypeCached(): BlockTypeInfo | null {
    const state = getView().getState();
    if (blockTypeCache && blockTypeCache.state === state) return blockTypeCache.value;
    const value = getBlockTypeUncached(state, registry);
    const key = JSON.stringify(value);
    if (!blockTypeCache || blockTypeCache.key !== key) blockTypeCache = { key, value, state };
    else blockTypeCache.state = state;
    return blockTypeCache.value;
  }
  return { getActiveMarks: getActiveMarksCached, getBlockType: getBlockTypeCached };
}
