// codeBlock keymap: Space/Enter language capture, Tab/Shift-Tab code indent, Enter newline, Mod-Enter exit.

import { newId } from "../../model/id.js";
import type { Block } from "../../model/types.js";
import { siblingsOf } from "../../store/store.js";
import type { Keymap } from "../keymap.js";
import { indentCode } from "./code-indent.js";
import { trySetLanguageFromTyped } from "./code-language.js";

export function codeBlockKeymap(): Keymap {
  return {
    " ": (ctx) => trySetLanguageFromTyped(ctx),
    // Tab/Shift-Tab indent/outdent the CODE (every line the selection
    // touches), never the block itself -- without these the key fell through
    // to the default keymap's block-level indent and nested the whole
    // codeBlock under its previous sibling.
    Tab: (ctx) => indentCode(ctx, 1),
    "Shift-Tab": (ctx) => indentCode(ctx, -1),
    Enter: (ctx) => {
      if (trySetLanguageFromTyped(ctx)) return true;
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
      const { parentId, index } = siblingsOf(ctx.state.store, sel.anchor.blockId);
      const newBlock: Block = { id: newId(), type: "paragraph", props: {}, content: [] };
      const caret = { blockId: newBlock.id, offset: 0 };
      ctx.dispatch((tx) => tx.insertBlock(parentId, index + 1, newBlock).setSelection({ type: "text", anchor: caret, focus: caret }));
      return true;
    },
  };
}
