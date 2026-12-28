export const IDE_CSS = `
/* The frame has zero specificity so a host class or selector can restyle it. */
:where([data-jul-editor-plugin="code-workspace-ide"]) { display: grid; grid-template-columns: minmax(min(205px, 50%), 26%) minmax(0, 1fr); container-type: inline-size; background: var(--jul-editor-code-bg); color: var(--jul-editor-code-fg); border: 1px solid var(--jul-editor-code-border); overflow: hidden; }
:where([data-jul-editor-plugin="code-workspace-ide"]:not([class])) { border-radius: 12px; font: 13px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace; }
:where([data-jul-editor-plugin="code-workspace-ide"] > aside) { background: var(--jul-editor-code-sidebar); border-right: 1px solid var(--jul-editor-code-border); padding: 10px; min-width: 0; }
[data-jul-editor-plugin="code-workspace-ide"] * { box-sizing: border-box; }
[data-jul-editor-plugin="code-workspace-ide"] button { font: inherit; color: var(--jul-editor-code-fg); background: transparent; border: 0; border-radius: 4px; padding: 3px 5px; cursor: pointer; }
[data-jul-editor-plugin="code-workspace-ide"] button:hover { background: var(--jul-editor-code-border); }
[data-jul-editor-plugin="code-workspace-ide"] button:focus-visible,
[data-jul-editor-plugin="code-workspace-ide"] input:focus-visible,
[data-jul-editor-plugin="code-workspace-ide"] textarea:focus-visible { outline: 1px solid var(--jul-editor-code-accent); outline-offset: 1px; }
[data-jul-editor-plugin="code-workspace-ide"] button[aria-current="page"],
[data-jul-editor-plugin="code-workspace-ide"] [role="tab"][aria-selected="true"] { color: var(--jul-editor-code-accent); background: var(--jul-editor-code-sidebar); }
[data-jul-editor-plugin="code-workspace-ide"] [role="tab"] { border-radius: 0; border-right: 1px solid var(--jul-editor-code-border); padding: 6px 10px; }
[data-jul-editor-plugin="code-workspace-ide"] input:not([type="checkbox"]) { font: inherit; color: var(--jul-editor-code-fg); background: var(--jul-editor-code-bg); border: 1px solid var(--jul-editor-code-border); border-radius: 4px; padding: 3px 5px; min-width: 0; }
[data-jul-editor-plugin="code-workspace-ide"] input[type="checkbox"] { accent-color: var(--jul-editor-code-accent); }
/* Zero specificity so a host can override: resets host inline-code styling (background, padding) that would paint stray boxes around the block-level preview lines. */
:where([data-jul-editor-code-preview] > code) { display: block; padding: 0; background: none; border: 0; border-radius: 0; font: inherit; color: inherit; }
/* The gutter and the code are two scroll containers, so the band is painted by two row elements that must line up exactly: the same 20px height, the same tint, and no uncolored strip between them. Gutter rows bleed over the gutter padding (-8px, see the inline style) to its left and right edges; code rows bleed over the pre padding (-10px) to the pane edges. The code pane starts right where the gutter ends, so together they cover the row from the left edge of the gutter to the right edge of the pane. */
[data-jul-editor-plugin="code-workspace-ide"] [data-jul-editor-code-gutter] [data-change="added"] { background: color-mix(in srgb, var(--jul-editor-code-added) 12%, transparent); }
[data-jul-editor-plugin="code-workspace-ide"] [data-jul-editor-code-gutter] [data-change="deleted"] { background: color-mix(in srgb, var(--jul-editor-code-removed) 12%, transparent); }
/* Full-row tint: the code area gets the same tint as the gutter. The code element is as wide as the longest line (min 100% of the pane) and each row bleeds over the pane padding, so the band reaches the right edge for short lines and stays put while scrolled horizontally. The rows live inside the scrolling preview, so they follow scroll, wrap-off layout and font size with no JS sync, and the textarea above them is untouched. */
[data-jul-editor-plugin="code-workspace-ide"] [data-jul-editor-code-preview] > code { min-width: 100%; width: max-content; }
[data-jul-editor-plugin="code-workspace-ide"] [data-jul-editor-code-preview] [data-change] { margin: 0 -10px; padding: 0 10px; }
[data-jul-editor-plugin="code-workspace-ide"] [data-jul-editor-code-preview] [data-change="added"] { background: color-mix(in srgb, var(--jul-editor-code-added) 12%, transparent); }
[data-jul-editor-plugin="code-workspace-ide"] [data-jul-editor-code-preview] [data-change="deleted"] { background: color-mix(in srgb, var(--jul-editor-code-removed) 12%, transparent); }
[data-jul-editor-workspace-title] { display: flex; grid-column: 1 / -1; align-items: center; gap: 10px; padding: 10px 14px; color: var(--jul-editor-code-fg); background: var(--jul-editor-code-sidebar); border-bottom: 1px solid var(--jul-editor-code-border); font: 600 13px/1.4 system-ui, sans-serif; overflow-wrap: anywhere; }
[data-jul-editor-workspace-title] > span { padding: 3px 5px; border-radius: 4px; background: var(--jul-editor-code-accent); color: var(--jul-editor-code-bg); font: bold 12px/1.2 monospace; }
[data-jul-editor-plugin="code-workspace-ide"] aside strong { color: var(--jul-editor-code-muted); font: 600 11px/2 system-ui, sans-serif; }
[data-jul-editor-plugin="code-workspace-ide"] aside ul ul { border-inline-start: 1px solid var(--jul-editor-code-border); }
[data-jul-editor-tree-entry] { min-height: 29px; }
[data-jul-editor-tree-entry] > button:first-child::before { content: ""; display: inline-block; width: 9px; height: 12px; margin-inline-end: 7px; border: 1px solid currentColor; border-radius: 2px; vertical-align: -1px; opacity: .7; }
[data-jul-editor-tree-entry][data-entry-kind="folder"] > button:first-child::before { width: 13px; height: 9px; border-top-width: 3px; }
[data-jul-editor-plugin="code-workspace-ide"] button[aria-current="page"] { background: color-mix(in srgb, var(--jul-editor-code-accent) 12%, transparent); }
[data-jul-editor-plugin="code-workspace-ide"] [role="tablist"] { background: var(--jul-editor-code-sidebar); overflow-x: auto; }
[data-jul-editor-plugin="code-workspace-ide"] [role="tab"] { flex: none; padding: 9px 13px; color: var(--jul-editor-code-muted); }
[data-jul-editor-plugin="code-workspace-ide"] [role="tab"][aria-selected="true"] { box-shadow: inset 0 2px var(--jul-editor-code-accent); background: var(--jul-editor-code-panel); color: var(--jul-editor-code-fg); }
[data-jul-editor-code-toolbar] > span:nth-child(2) { padding: 1px 7px; border: 1px solid var(--jul-editor-code-border); border-radius: 8px; }
[data-jul-editor-plugin="code-workspace-ide"] textarea::selection { background: color-mix(in srgb, var(--jul-editor-code-accent) 32%, transparent); }
@container (max-width: 510px) {
  :where([data-jul-editor-plugin="code-workspace-ide"] > aside, [data-jul-editor-plugin="code-workspace-ide"] > aside + div) { grid-column: 1 / -1; }
  :where([data-jul-editor-plugin="code-workspace-ide"] > aside) { max-height: 180px; overflow: auto; border-right: 0; border-bottom: 1px solid var(--jul-editor-code-border); }
}
`;
