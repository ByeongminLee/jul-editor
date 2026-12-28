// Attaches the block-level keymap hooks onto the built-in BlockSpec objects
// (same mutate-after-the-fact pattern as serde/builtins-serde.ts -- see that
// file's header comment for why: keeps model/builtins.ts DOM/view-agnostic
// while giving these specific block types real per-block key behavior).
// `attachBuiltinKeymaps()` is called once by view/editor.ts. IMPORTANT: it
// must be an actual FUNCTION CALL, not a bare `import "./builtins-keymap.js"`
// or a value import that's merely referenced-and-discarded -- @jul-editor/core's
// package.json has "sideEffects": false, and esbuild's tree-shaking silently
// drops both of those forms (verified empirically: the mutations vanished
// from the built dist/index.js). A call expression is assumed to have side
// effects and survives; that's why the mutations live inside a function
// instead of running at module top level like builtins-serde.ts's do (that
// file gets away with top-level mutation only because its callers import and
// functionally USE its `coreRegistry` export for real dispatch, not just to
// force the module to load).

import { codeBlock, table, tableCell, todoListItem } from "../model/builtins.js";
import type { Keymap } from "./keymap.js";
import { codeBlockKeymap } from "./builtins-keymap/code.js";
import { tableKeymap } from "./builtins-keymap/table.js";
import { tableCellKeymap } from "./builtins-keymap/table-cell.js";
import { todoListItemKeymap } from "./builtins-keymap/todo-list.js";

export function attachBuiltinKeymaps(): void {
  // ---- codeBlock: Enter inserts a literal newline, Mod-Enter exits it ------
  (codeBlock.keymap as Keymap) = codeBlockKeymap();

  // ---- todoListItem: Mod-Enter toggles checked ------------------------------
  (todoListItem.keymap as Keymap) = todoListItemKeymap();

  // ---- tableCell: Tab/Shift-Tab move between cells, last-cell Tab appends a row --
  (tableCell.keymap as Keymap) = tableCellKeymap();

  // ---- table (whole-table keymap, active when a `cells` Selection is
  // current -- keymap.ts's currentBlockKeymap looks it up by `sel.tableId` for
  // exactly that selection type).
  (table.keymap as Keymap) = tableKeymap();
}
