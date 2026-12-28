// tableCell keymap: Tab/Shift-Tab cell navigation, literal-newline Enter, grid ArrowUp/Down,
// Shift-Arrow cell-rectangle entry.

import { newId } from "../../model/id.js";
import type { Block } from "../../model/types.js";
import { contentLength, siblingsOf } from "../../store/store.js";
import { cellGridPosition, cellPosition, tableGrid } from "../../store/table.js";
import type { Point } from "../../store/types.js";
import type { Keymap, KeymapCtx } from "../keymap.js";
import { isAtFirstLine, isAtLastLine, plainText } from "./caret-edges.js";

function tabCell(ctx: KeymapCtx, direction: 1 | -1): boolean {
  const { store, selection } = ctx.state;
  if (selection?.type !== "text") return false;
  const cellId = selection.anchor.blockId;
  const pos = cellPosition(store, cellId);
  if (!pos) return false;
  const rows = store.records.get(pos.tableId)!.childIds;
  let target = store.records.get(pos.rowId)!.childIds[pos.col + direction];
  // Rows covered entirely by rowspans have no cells of their own.
  for (let r = pos.row + direction; !target && r >= 0 && r < rows.length; r += direction) {
    target = store.records.get(rows[r]!)!.childIds.at(direction === 1 ? 0 : -1);
  }
  if (target) {
    const caret = { blockId: target, offset: contentLength(store.records.get(target)?.content) };
    ctx.dispatch((tx) => tx.setSelection({ type: "text", anchor: caret, focus: caret }));
  } else if (direction === 1) {
    ctx.dispatch((tx) => tx.addRowAfter(cellId));
  }
  return true;
}

// Tab/Shift-Tab move between cells, last-cell Tab appends a row.
export function tableCellKeymap(): Keymap {
  return {
    Tab: (ctx) => tabCell(ctx, 1),
    "Shift-Tab": (ctx) => tabCell(ctx, -1),

    // ---- Enter/Mod-Enter: a cell's own content is 'inline', so the
    // DEFAULT Enter (beforeinput's insertParagraph -> splitBlock) would wrongly
    // split the cell into two sibling blocks -- literal '\n' instead, same
    // shape as codeBlock's own Enter handler above. Mod-Enter exits the WHOLE
    // TABLE (not just the cell), unlike codeBlock's "exit after the block".

    Enter: (ctx) => {
      const sel = ctx.state.selection;
      if (!sel || sel.type !== "text") return false;
      const at = sel.anchor;
      const caret = { blockId: at.blockId, offset: at.offset + 1 };
      ctx.dispatch((tx) =>
        (sel.anchor.blockId === sel.focus.blockId && sel.anchor.offset === sel.focus.offset ? tx : tx.deleteRange(sel))
          .insertText(at, "\n")
          .setSelection({ type: "text", anchor: caret, focus: caret }),
      );
      return true;
    },
    "Mod-Enter": (ctx) => {
      const sel = ctx.state.selection;
      if (!sel || sel.type !== "text") return false;
      const pos = cellPosition(ctx.state.store, sel.anchor.blockId);
      if (!pos) return false;
      const { parentId, index } = siblingsOf(ctx.state.store, pos.tableId);
      const newBlock: Block = { id: newId(), type: "paragraph", props: {}, content: [] };
      const caret = { blockId: newBlock.id, offset: 0 };
      ctx.dispatch((tx) => tx.insertBlock(parentId, index + 1, newBlock).setSelection({ type: "text", anchor: caret, focus: caret }));
      return true;
    },

    // ---- ArrowUp/Down: move to the same GRID
    // column in the adjacent row -- the DEFAULT arrow behavior would instead
    // follow the headless (no CSS grid) DOM's own linear stacking, i.e. "next
    // cell in this row", since a table renders as plain nested divs with no
    // visual grid layout of its own in core. Uses `tableGrid`/
    // `cellGridPosition` (not raw childIds indices) so a merged cell's own
    // colspan/rowspan doesn't misalign which column ArrowUp/Down lands in
    // across a merge boundary. ArrowDown from the table's very last row exits
    // it entirely (moves to the block right after the table, offset 0).

    ArrowUp: (ctx) => {
      const sel = ctx.state.selection;
      if (!sel || sel.type !== "text" || sel.anchor.blockId !== sel.focus.blockId) return false;
      const store = ctx.state.store;
      const rec = store.records.get(sel.anchor.blockId);
      if (!isAtFirstLine(ctx.root, sel.anchor.blockId, plainText(rec?.content), sel.anchor.offset)) return false;
      const pos = cellGridPosition(store, ctx.registry, sel.anchor.blockId);
      if (!pos || pos.row <= 0) return false;
      const grid = tableGrid(store, ctx.registry, pos.tableId);
      const aboveCellId = grid[pos.row - 1]?.[pos.col]?.cellId ?? null;
      if (!aboveCellId) return false;
      const offset = Math.min(sel.anchor.offset, contentLength(store.records.get(aboveCellId)?.content));
      const caret = { blockId: aboveCellId, offset };
      ctx.dispatch((tx) => tx.setSelection({ type: "text", anchor: caret, focus: caret }));
      return true;
    },
    ArrowDown: (ctx) => {
      const sel = ctx.state.selection;
      if (!sel || sel.type !== "text" || sel.anchor.blockId !== sel.focus.blockId) return false;
      const store = ctx.state.store;
      const rec = store.records.get(sel.anchor.blockId);
      if (!isAtLastLine(ctx.root, sel.anchor.blockId, plainText(rec?.content), sel.anchor.offset)) return false;
      const pos = cellGridPosition(store, ctx.registry, sel.anchor.blockId);
      if (!pos) return false;
      // `pos.row + pos.rowspan` (not `pos.row + 1`) -- every grid row this
      // cell's OWN rowspan already covers is still the same cell, so the
      // real "next" row starts right after its own bottom edge.
      if (pos.row + pos.rowspan < pos.rows) {
        const grid = tableGrid(store, ctx.registry, pos.tableId);
        const belowCellId = grid[pos.row + pos.rowspan]?.[pos.col]?.cellId ?? null;
        if (!belowCellId) return false;
        const offset = Math.min(sel.anchor.offset, contentLength(store.records.get(belowCellId)?.content));
        const caret = { blockId: belowCellId, offset };
        ctx.dispatch((tx) => tx.setSelection({ type: "text", anchor: caret, focus: caret }));
        return true;
      }
      // Last row: exit the table to the block right after IT (its own next
      // SIBLING, not nextBlockInPreOrder -- that descends into a container's
      // own first child first, which for a table would just re-enter it). A
      // trailing paragraph always exists there when the table is the last
      // block overall (model/canonical.ts's normalization); when something
      // else already follows it and that block has no text-caret slot of its
      // own, this simply doesn't handle the key (falls through to
      // whatever the outer keydown chain does with a plain ArrowDown next,
      // same as any other block boundary it doesn't specially own).
      const { parentId, index } = siblingsOf(store, pos.tableId);
      const siblings = parentId ? store.records.get(parentId)!.childIds : store.rootIds;
      const nextId = siblings[index + 1];
      if (!nextId) return false;
      const nextSpec = ctx.registry.blocks.get(store.records.get(nextId)?.type ?? "");
      if (nextSpec?.content !== "inline" && nextSpec?.content !== "code") return false;
      const caret: Point = { blockId: nextId, offset: 0 };
      ctx.dispatch((tx) => tx.setSelection({ type: "text", anchor: caret, focus: caret }));
      return true;
    },

    // ---- Shift-Arrow at a cell edge: starts a
    // `cells` rectangle covering this cell + the adjacent one, in GRID
    // coordinates (`cellGridPosition`, not raw childIds indices -- correct
    // across a merged cell's own span). Anywhere else in the cell's own text,
    // falls through to the browser's ordinary text-selection extension
    // (only ever between two cells, never a
    // partial-cell + rectangle mix).

    "Shift-ArrowRight": (ctx) => {
      const sel = ctx.state.selection;
      if (!sel || sel.type !== "text" || sel.anchor.blockId !== sel.focus.blockId) return false;
      const store = ctx.state.store;
      const len = contentLength(store.records.get(sel.anchor.blockId)?.content);
      if (sel.focus.offset !== len) return false;
      const pos = cellGridPosition(store, ctx.registry, sel.anchor.blockId);
      if (!pos || pos.col + pos.colspan >= pos.cols) return false;
      ctx.dispatch((tx) => tx.setSelection({ type: "cells", tableId: pos.tableId, anchor: [pos.row, pos.col], focus: [pos.row, pos.col + pos.colspan] }));
      return true;
    },
    "Shift-ArrowLeft": (ctx) => {
      const sel = ctx.state.selection;
      if (!sel || sel.type !== "text" || sel.anchor.blockId !== sel.focus.blockId) return false;
      if (sel.focus.offset !== 0) return false;
      const pos = cellGridPosition(ctx.state.store, ctx.registry, sel.anchor.blockId);
      if (!pos || pos.col <= 0) return false;
      ctx.dispatch((tx) => tx.setSelection({ type: "cells", tableId: pos.tableId, anchor: [pos.row, pos.col], focus: [pos.row, pos.col - 1] }));
      return true;
    },
    "Shift-ArrowDown": (ctx) => {
      const sel = ctx.state.selection;
      if (!sel || sel.type !== "text" || sel.anchor.blockId !== sel.focus.blockId) return false;
      const store = ctx.state.store;
      if (!isAtLastLine(ctx.root, sel.anchor.blockId, plainText(store.records.get(sel.anchor.blockId)?.content), sel.focus.offset)) return false;
      const pos = cellGridPosition(store, ctx.registry, sel.anchor.blockId);
      if (!pos || pos.row + pos.rowspan >= pos.rows) return false;
      ctx.dispatch((tx) => tx.setSelection({ type: "cells", tableId: pos.tableId, anchor: [pos.row, pos.col], focus: [pos.row + pos.rowspan, pos.col] }));
      return true;
    },
    "Shift-ArrowUp": (ctx) => {
      const sel = ctx.state.selection;
      if (!sel || sel.type !== "text" || sel.anchor.blockId !== sel.focus.blockId) return false;
      const store = ctx.state.store;
      if (!isAtFirstLine(ctx.root, sel.anchor.blockId, plainText(store.records.get(sel.anchor.blockId)?.content), sel.focus.offset)) return false;
      const pos = cellGridPosition(store, ctx.registry, sel.anchor.blockId);
      if (!pos || pos.row <= 0) return false;
      ctx.dispatch((tx) => tx.setSelection({ type: "cells", tableId: pos.tableId, anchor: [pos.row, pos.col], focus: [pos.row - 1, pos.col] }));
      return true;
    },
  };
}
