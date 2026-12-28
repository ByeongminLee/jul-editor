// table keymap: active while a `cells` Selection is current. Arrows collapse the rectangle,
// Shift-Arrows grow or shrink it.

import type { Keymap } from "../keymap.js";
import { collapseCellsSelection, extendCellsSelection } from "./cells.js";

export function tableKeymap(): Keymap {
  return {
    ArrowUp: (ctx) => collapseCellsSelection(ctx, -1, 0),
    ArrowDown: (ctx) => collapseCellsSelection(ctx, 1, 0),
    ArrowLeft: (ctx) => collapseCellsSelection(ctx, 0, -1),
    ArrowRight: (ctx) => collapseCellsSelection(ctx, 0, 1),
    "Shift-ArrowUp": (ctx) => extendCellsSelection(ctx, -1, 0),
    "Shift-ArrowDown": (ctx) => extendCellsSelection(ctx, 1, 0),
    "Shift-ArrowLeft": (ctx) => extendCellsSelection(ctx, 0, -1),
    "Shift-ArrowRight": (ctx) => extendCellsSelection(ctx, 0, 1),
  };
}
