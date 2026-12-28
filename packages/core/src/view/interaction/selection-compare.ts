import type { Point, Selection } from "../../store/types.js";

// Plain boolean, not a type predicate: every call site already has `sel`
// narrowed to the text variant by the time it calls this (typically via a
// preceding `sel.type !== "text"` guard) -- a predicate whose param type
// exactly equals its own asserted type makes TS narrow the "false" branch to
// `never` (a real, pre-existing DTS-build-blocking issue: rollup-plugin-dts
// only started fully type-checking this module once the Extensions type
// became part of the publicly exported type graph).
export function collapsed(sel: Extract<Selection, { type: "text" }>): boolean {
  return samePoint(sel.anchor, sel.focus);
}

export function sameSelection(a: Selection | null, b: Selection | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.type === "text" && b.type === "text") {
    return samePoint(a.anchor, b.anchor) && samePoint(a.focus, b.focus);
  }
  if (a.type === "block" && b.type === "block") {
    return a.ids.length === b.ids.length && a.ids.every((id, index) => id === b.ids[index]);
  }
  if (a.type !== "cells" || b.type !== "cells") return false;
  return a.tableId === b.tableId && a.anchor[0] === b.anchor[0] && a.anchor[1] === b.anchor[1]
    && a.focus[0] === b.focus[0] && a.focus[1] === b.focus[1];
}

function samePoint(a: Point, b: Point): boolean {
  return a.blockId === b.blockId && a.offset === b.offset;
}
