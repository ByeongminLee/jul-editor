// DOM MutationObserver guard: a characterData change is absorbed into the model, and a structural
// change outside our own render pass (and outside the composing block) reverts that block by
// re-rendering it from the model. Moved verbatim out of attachInteraction (view/interaction.ts).
// The caller keeps the observe() call and owns the observer's lifetime (drain/disconnect).

import type { ComposeRef } from "../ime.js";
import { closestBlockId, isInsideVoid } from "../dom.js";

export interface DomObserverCtx {
  root: HTMLElement;
  compose: ComposeRef;
  render: (forceIds?: ReadonlySet<string>) => void;
  restoreSelection: () => void;
  sync: (blockId: string | null) => void;
}

export function createDomObserver(ctx: DomObserverCtx): MutationObserver {
  const { root, compose, render, restoreSelection, sync } = ctx;

  return new MutationObserver((records) => {
    const reverted = new Set<string>();
    for (const rec of records) {
      if (isInsideVoid(rec.target)) continue;
      const blockId = closestBlockId(rec.target, root);
      if (rec.type === "characterData") {
        sync(blockId);
      } else if (rec.type === "childList" && blockId && blockId !== compose.id) {
        // Structural change outside our own render pass and outside the
        // actively-composing block: revert by re-rendering that block from
        // the model (force: the DOM, and anything render.ts cached about it,
        // can no longer be trusted).
        reverted.add(blockId);
      }
    }
    if (reverted.size > 0) {
      render(reverted);
      restoreSelection();
    }
  });
}
