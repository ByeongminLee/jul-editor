// todoListItem keymap: Mod-Enter toggles the checked prop.

import { getProp } from "../../model/canonical.js";
import type { Keymap } from "../keymap.js";

export function todoListItemKeymap(): Keymap {
  return {
    "Mod-Enter": (ctx) => {
      const sel = ctx.state.selection;
      const blockId = sel?.type === "text" ? sel.anchor.blockId : sel?.type === "block" ? sel.ids[0] : undefined;
      if (!blockId) return false;
      const rec = ctx.state.store.records.get(blockId);
      if (!rec) return false;
      const checked = getProp<boolean>({ id: rec.id, type: rec.type, props: rec.props }, "checked", ctx.registry);
      ctx.dispatch((tx) => tx.setProps(blockId, { checked: !checked }));
      return true;
    },
  };
}
