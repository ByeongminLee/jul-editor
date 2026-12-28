import { useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { CommentsController } from "../controller.js";

// ---- highlight styles --------------------------------------------------------------------

const safeId = (id: string): string => id.replace(/["\\\]]/g, "");

/** Stylesheet for anchored text: base highlight, hovered/selected thread, resolved threads
 * (faded), block-anchored threads. Per-thread selectors are generated from controller state
 * (no DOM mutation, so it survives every re-render). Colors: --jul-editor-comment-bg,
 * -bg-active, -border, -resolved-bg. */
export function CommentStyles({ controller }: { controller: CommentsController }): ReactNode {
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  const mark = (id: string) => `[data-mark="comment"][data-mark-thread-id="${safeId(id)}"]`;
  const block = (id: string) => `[data-jul-editor-block][data-id="${safeId(id)}"]`;
  let css = `
[data-mark="comment"]{background:var(--jul-editor-comment-bg,rgba(255,200,0,.28));border-bottom:2px solid var(--jul-editor-comment-border,rgba(230,160,0,.7));cursor:pointer;transition:background .12s}
`;
  for (const v of state.threads) {
    const id = v.thread.id;
    const anchor = v.thread.anchor;
    const target = anchor.type === "block" ? block(anchor.blockId) : mark(id);
    if (anchor.type === "block") css += `${target}{box-shadow:inset 3px 0 0 var(--jul-editor-comment-border,rgba(230,160,0,.7))}\n`;
    if (v.thread.status === "resolved") css += `${target}{background:var(--jul-editor-comment-resolved-bg,transparent);border-bottom-color:transparent}\n`;
    if (state.hoveredThreadId === id || state.selectedThreadId === id) {
      css += `${target}{background:var(--jul-editor-comment-bg-active,rgba(255,200,0,.5));border-bottom-color:var(--jul-editor-comment-border,rgba(230,160,0,1))}\n`;
    }
  }
  return <style data-jul-editor-comment-styles="">{css}</style>;
}

export const css = {
  root: { display: "flex", flexDirection: "column", gap: 8, fontSize: 13, color: "var(--jul-editor-comment-fg,inherit)" } as CSSProperties,
  card: { border: "1px solid var(--jul-editor-comment-card-border,rgba(128,128,128,.3))", borderRadius: 8, padding: 10, background: "var(--jul-editor-comment-card-bg,transparent)", display: "flex", flexDirection: "column", gap: 8 } as CSSProperties,
  cardSelected: { borderColor: "var(--jul-editor-comment-border,rgba(230,160,0,1))", boxShadow: "0 0 0 1px var(--jul-editor-comment-border,rgba(230,160,0,1))" } as CSSProperties,
  muted: { opacity: 0.65, fontSize: 12 } as CSSProperties,
  row: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" } as CSSProperties,
  input: { width: "100%", boxSizing: "border-box", font: "inherit", padding: 6, borderRadius: 6, border: "1px solid rgba(128,128,128,.4)", background: "transparent", color: "inherit", resize: "vertical" } as CSSProperties,
  btn: { font: "inherit", fontSize: 12, padding: "2px 8px", borderRadius: 6, border: "1px solid rgba(128,128,128,.4)", background: "transparent", color: "inherit", cursor: "pointer" } as CSSProperties,
};
