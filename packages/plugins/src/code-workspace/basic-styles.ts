import { WORKSPACE_PALETTE } from "./workspace-palette.js";

// Keep every selector at zero specificity so a host can customize any slot.
export const BASIC_CSS = `
:where([data-jul-editor-plugin="code-workspace"]) {
  --jul-editor-code-bg: ${WORKSPACE_PALETTE.background};
  --jul-editor-code-sidebar: ${WORKSPACE_PALETTE.sidebar};
  --jul-editor-code-fg: ${WORKSPACE_PALETTE.foreground};
  --jul-editor-code-muted: ${WORKSPACE_PALETTE.muted};
  --jul-editor-code-border: ${WORKSPACE_PALETTE.border};
  --jul-editor-code-accent: ${WORKSPACE_PALETTE.accent};
  container-type: inline-size; overflow: hidden; border: 1px solid var(--jul-editor-code-border); border-radius: 11px; background: var(--jul-editor-code-bg); color: var(--jul-editor-code-fg); font: 13px/1.65 ui-monospace, SFMono-Regular, Consolas, monospace;
}
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-title]) { padding: 12px 16px; border-bottom: 1px solid var(--jul-editor-code-border); background: var(--jul-editor-code-sidebar); color: var(--jul-editor-code-fg); font: 600 13px/1.4 ui-sans-serif, system-ui, sans-serif; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tabs]) { display: flex; gap: 3px; min-height: 38px; overflow-x: auto; padding: 5px 8px 0; border-bottom: 1px solid var(--jul-editor-code-border); background: var(--jul-editor-code-sidebar); }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tabs] button) { flex: 0 0 auto; padding: 5px 11px 7px; border: 1px solid transparent; border-radius: 6px 6px 0 0; background: transparent; color: var(--jul-editor-code-muted); font: 11px ui-monospace, SFMono-Regular, Consolas, monospace; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tabs] button[aria-selected="true"]) { border-color: var(--jul-editor-code-border); border-bottom-color: var(--jul-editor-code-bg); box-shadow: inset 0 2px #f47721; background: var(--jul-editor-code-bg); color: var(--jul-editor-code-fg); }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-layout]) { display: grid; grid-template-columns: minmax(154px, 27%) minmax(0, 1fr); min-height: 210px; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-layout]:not(:has([data-jul-editor-code-tree]))) { grid-template-columns: minmax(0, 1fr); }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tree]) { min-width: 0; padding: 12px 9px; overflow: auto; border-right: 1px solid var(--jul-editor-code-border); background: var(--jul-editor-code-sidebar); color: var(--jul-editor-code-muted); font-size: 11px; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tree] ul) { margin: 0; padding: 0 0 0 12px; list-style: none; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tree] > ul) { padding-left: 0; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tree] li) { margin: 0; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tree] summary) { padding: 3px 6px; cursor: pointer; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tree] button) { width: 100%; min-width: 0; padding: 3px 6px; overflow: hidden; border: 0; border-radius: 4px; background: transparent; color: inherit; font: inherit; text-align: left; text-overflow: ellipsis; white-space: nowrap; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tree] button:hover), :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tree] button[aria-current="page"]) { background: light-dark(#ffeadb, #392a22); color: var(--jul-editor-code-accent); }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-panel]) { min-width: 0; padding-bottom: 16px; overflow: auto; background: var(--jul-editor-code-bg); }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-path]) { padding: 9px 17px; border-bottom: 1px solid var(--jul-editor-code-border); color: var(--jul-editor-code-muted); font-size: 10px; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-viewport]) { padding: 7px 0; overflow-x: auto; display: grid; grid-template-columns: minmax(100%, max-content); }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-line]) { display: grid; grid-template-columns: 54px 1fr; min-height: 21px; white-space: pre; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-line] code) { display: block; margin: 0; padding: 0 18px 0 0; border: 0; border-radius: 0; box-shadow: none; background: transparent; color: var(--jul-editor-code-fg); font: inherit; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-gutter]) { padding: 0 12px 0 4px; color: var(--jul-editor-code-muted); text-align: right; user-select: none; display: grid; grid-template-columns: 14px minmax(0, 1fr); column-gap: 4px; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-marker-slot]) { text-align: center; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-line][data-change="added"]) { background: light-dark(#e4f5e9, #163326); }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-line][data-change="added"] [data-jul-editor-code-gutter]) { color: ${WORKSPACE_PALETTE.added}; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-line][data-change="deleted"]) { background: light-dark(#fce9ea, #3a2023); }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-line][data-change="deleted"] [data-jul-editor-code-gutter]) { color: ${WORKSPACE_PALETTE.removed}; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-line][data-change="modified"]) { background: light-dark(#fbefd9, #38301e); }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-line][data-change="modified"] [data-jul-editor-code-gutter]) { color: light-dark(#835e1e, #efbb69); }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="keyword"]), :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="meta"]) { color: ${WORKSPACE_PALETTE.keyword}; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="string"]), :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="literal"]) { color: ${WORKSPACE_PALETTE.string}; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="comment"]) { color: ${WORKSPACE_PALETTE.comment}; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="number"]), :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="attr"]) { color: ${WORKSPACE_PALETTE.number}; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="title"]), :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="function"]) { color: ${WORKSPACE_PALETTE.function}; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="type"]), :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-token="built_in"]) { color: ${WORKSPACE_PALETTE.type}; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-controls]) { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px 14px; margin: 0; padding: 17px; border: 0; border-top: 1px solid var(--jul-editor-code-border); background: var(--jul-editor-code-sidebar); color: var(--jul-editor-code-fg); font: 11px/1.5 ui-sans-serif, system-ui, sans-serif; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-controls] legend) { float: left; grid-column: 1 / -1; padding: 0 0 5px; color: var(--jul-editor-code-fg); font-weight: 700; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-controls] label) { display: flex; align-items: center; gap: 7px; min-width: 0; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-controls] label:has(textarea)) { grid-column: 1 / -1; align-items: stretch; flex-direction: column; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-controls] input:not([type="checkbox"])), :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-controls] textarea) { min-width: 0; width: 100%; padding: 6px 8px; border: 1px solid var(--jul-editor-code-border); border-radius: 5px; background: var(--jul-editor-code-bg); color: var(--jul-editor-code-fg); font: 11px/1.5 ui-monospace, monospace; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-controls] textarea) { min-height: 105px; resize: vertical; }
:where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-controls] button) { padding: 5px 8px; border: 1px solid var(--jul-editor-code-border); border-radius: 5px; background: var(--jul-editor-code-sidebar); color: var(--jul-editor-code-fg); font-size: 11px; }
@container (max-width: 510px) {
  :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-layout]) { grid-template-columns: minmax(0, 1fr); }
  :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-tree]) { max-height: 180px; border-right: 0; border-bottom: 1px solid var(--jul-editor-code-border); }
  :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-line]) { grid-template-columns: 40px 1fr; }
  :where([data-jul-editor-plugin="code-workspace"] [data-jul-editor-code-controls]) { grid-template-columns: 1fr; }
}
`;
