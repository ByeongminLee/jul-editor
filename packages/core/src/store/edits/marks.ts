import { isText } from "../../model/canonical.js";
import type { Registry } from "../../model/schema.js";
import type { Inline, Json, Mark } from "../../model/types.js";
import { contentLength, nextBlockInPreOrder, orderPoints, sliceContent } from "../store.js";
import { tableGrid } from "../table.js";
import type { Op, Selection, Store } from "../types.js";
import { replaceContentOp } from "./ops.js";

// ---- toggleMark --------------------------------------------------------------

/** The cell ids a `cells` selection rectangle covers (each merged cell once), in grid order. */
export function cellSelectionIds(store: Store, registry: Registry, selection: Extract<Selection, { type: "cells" }>): string[] {
  const grid = tableGrid(store, registry, selection.tableId);
  const minR = Math.min(selection.anchor[0], selection.focus[0]);
  const maxR = Math.max(selection.anchor[0], selection.focus[0]);
  const minC = Math.min(selection.anchor[1], selection.focus[1]);
  const maxC = Math.max(selection.anchor[1], selection.focus[1]);
  const seen = new Set<string>();
  const ids: string[] = [];
  for (let r = minR; r <= maxR && r < grid.length; r++) {
    const row = grid[r] ?? [];
    for (let c = minC; c <= maxC && c < row.length; c++) {
      const g = row[c];
      if (!g || seen.has(g.cellId)) continue;
      seen.add(g.cellId);
      ids.push(g.cellId);
    }
  }
  return ids;
}

/** The per-block content ranges a selection formats: a text range block by block, or every selected
 * cell's whole content for a `cells` rectangle. With a registry, blocks whose content is not rich
 * inline text (a codeBlock's `content: "code"`) are left out: they hold no marks. */
export function markRanges(store: Store, selection: Selection, registry?: Registry): { blockId: string; from: number; to: number }[] {
  let ranges: { blockId: string; from: number; to: number }[];
  if (selection.type === "cells") {
    if (!registry) return [];
    ranges = cellSelectionIds(store, registry, selection).map((blockId) => ({ blockId, from: 0, to: contentLength(store.records.get(blockId)?.content) }));
  } else if (selection.type === "text") {
    const [start, end] = orderPoints(store, selection.anchor, selection.focus);
    const blockIds: string[] = [start.blockId];
    let cur: string | null = start.blockId;
    while (cur !== end.blockId) {
      cur = nextBlockInPreOrder(store, cur);
      if (cur === null) break;
      blockIds.push(cur);
    }
    ranges = blockIds.map((blockId) => {
      const len = contentLength(store.records.get(blockId)?.content);
      return { blockId, from: blockId === start.blockId ? start.offset : 0, to: blockId === end.blockId ? end.offset : len };
    });
  } else return [];
  if (!registry) return ranges;
  return ranges.filter(({ blockId }) => {
    const type = store.records.get(blockId)?.type;
    return type !== undefined && registry.blocks.get(type)?.content === "inline";
  });
}

export function buildToggleMarkOps(store: Store, selection: Selection, markType: string, attrs: Record<string, Json> | undefined, registry?: Registry): Op[] {
  const ranges = markRanges(store, selection, registry);
  if (ranges.length === 0) return [];

  const isMarked = (inl: Inline): boolean => isText(inl) && (inl.marks ?? []).some((m) => m.type === markType);
  const allMarked = ranges.every(({ blockId, from, to }) => {
    const slice = sliceContent(store.records.get(blockId)?.content ?? [], from, to);
    return slice.every((inl) => !isText(inl) || isMarked(inl));
  });

  const ops: Op[] = [];
  for (const { blockId, from, to } of ranges) {
    if (from === to) continue;
    const slice = sliceContent(store.records.get(blockId)?.content ?? [], from, to);
    const toggled = slice.map((inl): Inline => {
      if (!isText(inl)) return inl; // mentions/generics pass through unaffected
      const marks = inl.marks ?? [];
      let nextMarks: Mark[];
      if (allMarked) nextMarks = marks.filter((m) => m.type !== markType);
      else nextMarks = marks.some((m) => m.type === markType) ? marks : [...marks, attrs ? { type: markType, attrs } : { type: markType }];
      return nextMarks.length ? { type: "text", text: inl.text, marks: nextMarks } : { type: "text", text: inl.text };
    });
    ops.push(replaceContentOp(blockId, from, to, toggled));
  }
  return ops;
}
