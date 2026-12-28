// Undo-merge policy for one dispatch: decides whether its ops fold into the previous history entry.

import type { TransactionResult } from "../../store/transaction.js";

/** A dispatch's forward ops are mergeable into the previous undo entry only
 * when BOTH: the interaction layer flagged it as a genuine typing-burst
 * character (Extensions.mergeIntent -- ordinary typing, Backspace/Delete of
 * one grapheme, Shift+Enter's '\n', IME/absorbed composition text; never a
 * mark toggle, paste, or input-rule/suggestion conversion, even though those
 * can ALSO produce a same-block replaceContent-shaped op list), AND every one
 * of its ops is a same-block replaceContent (store/history.ts's 500ms
 * window) -- any structural op (split/merge/setType/indent/insertBlock/
 * removeBlock/moveBlock/setProps) always starts a fresh undo step regardless
 * of the flag. A selection-only dispatch (no ops at all) is never pushed to
 * history -- nothing to undo. */
// (drag-handle drop resolution -- targetId/placement -> concrete
// (parentId, index) -- now lives on store/transaction.ts's exported
// resolveMoveTarget, reused below both for a single moveBlockTo's pre-check
// (so a fully invalid drop stays a true no side effect at all no-op, same as
// before) and by Transaction.moveBlockTo itself, which moveBlocksTo chains
// inside one transaction to batch several moves into one undo step.)

export function mergeInfo(result: TransactionResult, typingIntent: boolean, callerMergeable?: boolean): { blockId?: string; mergeable?: boolean; startsGroup?: boolean } {
  if (typingIntent) {
    const ids = new Set<string>();
    for (const op of result.inverseOps) {
      if (op.type !== "replaceContent") {
        const selection = result.state.selection;
        return selection?.type === "text" && selection.anchor.blockId === selection.focus.blockId && selection.anchor.offset === selection.focus.offset
          ? { blockId: selection.anchor.blockId, mergeable: true, startsGroup: true }
          : { mergeable: false };
      }
      ids.add(op.id);
    }
    if (ids.size !== 1) return { mergeable: false };
    return { blockId: [...ids][0], mergeable: true };
  }
  // `editor.update(build, { mergeable: true })`'s own opt-in (Editor's
  // own doc comment) -- every resulting op must be a same-block `setProps`
  // patching the exact same prop keys as each other (never a structural op,
  // and never a differently-keyed patch, e.g. typing a caption then clicking
  // align must NOT fold into one undo step). The key set is folded into the
  // synthetic "blockId" history.ts merges on, so its own plain `blockId ===
  // blockId` + 500ms-window check (unchanged) does the rest.
  if (callerMergeable) {
    const ids = new Set<string>();
    let keys: string[] | null = null;
    for (const op of result.inverseOps) {
      if (op.type !== "setProps") return { mergeable: false };
      ids.add(op.id);
      const opKeys = Object.keys(op.patch).sort();
      if (keys === null) keys = opKeys;
      else if (keys.join(",") !== opKeys.join(",")) return { mergeable: false };
    }
    if (ids.size !== 1 || !keys) return { mergeable: false };
    return { blockId: `${[...ids][0]}\u0000props\u0000${keys.join(",")}`, mergeable: true };
  }
  return { mergeable: false };
}
