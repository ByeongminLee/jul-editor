/** Optional stylesheet: lays the `columns` children container out as a flex row (stacks on narrow screens),
 * and styles the column divider. Light and dark both come from CSS variables the host may override. */
export const COLUMNS_CSS = `
:root{--jul-columns-line:rgba(0,0,0,.14);--jul-columns-line-hot:#2563eb;--jul-columns-focus:#2563eb}
@media (prefers-color-scheme:dark){:root{--jul-columns-line:rgba(255,255,255,.18);--jul-columns-line-hot:#60a5fa;--jul-columns-focus:#93c5fd}}
[data-type="columns"]>[data-jul-editor-children]{display:flex;gap:16px;align-items:flex-start}
[data-type="columns"]>[data-jul-editor-children]>[data-type="column"]{flex:var(--jul-column-weight, 1) 1 0;min-width:0;position:relative}
[data-type="column"]{padding:2px 4px;border-radius:4px}
[data-type="columns"]:hover>[data-jul-editor-children]>[data-type="column"]{outline:1px dashed var(--jul-columns-line)}
[data-jul-column-handle]{position:absolute;left:-10px;top:0;bottom:0;width:8px;cursor:col-resize;touch-action:none;border-radius:4px;background:transparent;z-index:1}
[data-jul-column-handle]::after{content:"";position:absolute;left:3px;top:4px;bottom:4px;width:2px;border-radius:2px;background:var(--jul-columns-line)}
[data-jul-column-handle]:hover::after,[data-jul-column-handle]:focus-visible::after{background:var(--jul-columns-line-hot)}
[data-jul-column-handle]:focus-visible{outline:2px solid var(--jul-columns-focus);outline-offset:1px}
@media (max-width:640px){[data-type="columns"]>[data-jul-editor-children]{flex-direction:column;align-items:stretch}[data-type="columns"]>[data-jul-editor-children]>[data-type="column"]{flex:none}[data-jul-column-handle]{display:none}}
`;
