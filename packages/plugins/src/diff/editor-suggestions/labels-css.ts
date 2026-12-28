export interface EditorSuggestionLabels {
  accept: string;
  reject: string;
  /** aria-label of the floating toolbar. */
  toolbar: string;
}

export const DEFAULT_EDITOR_SUGGESTION_LABELS: EditorSuggestionLabels = { accept: "Accept", reject: "Reject", toolbar: "Suggested change" };

/** Class names put on range decorations / ghost widgets; style them in the host (see SUGGESTION_CSS). */
export const SUGGESTION_CLASSES = { ins: "jul-editor-suggest-ins", del: "jul-editor-suggest-del", fmt: "jul-editor-suggest-fmt" } as const;

/** Optional stylesheet for the decorations and the Accept/Reject widgets (CSS variables, no inline styles). */
export const SUGGESTION_CSS = `
.jul-editor-suggest-ins{background:var(--jul-editor-diff-ins-bg,rgba(46,160,67,.16));text-decoration:underline;text-decoration-color:var(--jul-editor-diff-ins-line,#2ea043);text-decoration-thickness:2px;text-underline-offset:2px}
.jul-editor-suggest-del{background:var(--jul-editor-diff-del-bg,rgba(248,81,73,.14));text-decoration:line-through;text-decoration-color:var(--jul-editor-diff-del-line,#f85149)}
.jul-editor-suggest-fmt{background:var(--jul-editor-diff-fmt-bg,rgba(56,139,253,.18))}
[data-jul-editor-suggest-ghost]{user-select:none}
[data-jul-editor-suggest-anchor]{display:inline-block;width:0;height:0;overflow:hidden}
[data-change][data-active]{outline:1px solid var(--jul-editor-diff-author,rgba(100,100,100,.5));outline-offset:1px;border-radius:2px}
[data-jul-editor-suggest-control]{position:fixed;z-index:1000;display:flex;gap:2px;padding:2px;border-radius:6px;background:var(--jul-editor-suggest-control-bg,#fff);color:var(--jul-editor-suggest-control-ink,#1f2328);border:1px solid var(--jul-editor-diff-author,rgba(0,0,0,.18));box-shadow:0 2px 8px rgba(0,0,0,.15)}
[data-jul-editor-suggest-control][hidden]{display:none}
[data-jul-editor-suggest-control] button{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:4px;background:transparent;color:inherit;cursor:pointer}
[data-jul-editor-suggest-control] button:hover,[data-jul-editor-suggest-control] button:focus-visible{background:rgba(127,127,127,.2)}
[data-jul-editor-suggest-control] button[data-action=accept]{color:var(--jul-editor-diff-ins-line,#2ea043)}
[data-jul-editor-suggest-control] button[data-action=reject]{color:var(--jul-editor-diff-del-line,#f85149)}
[data-jul-editor-suggest-control] svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
`;
