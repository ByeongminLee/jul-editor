/** Optional stylesheet for the Confluence-style blocks. Colors are CSS variables (light by default, dark via
 * prefers-color-scheme or [data-theme="dark"]). Every text is at least 13px. Chips carry their meaning in the
 * label, so the color is an extra cue, not the only one. */
export const CONFLUENCE_CSS = `
:root{--jul-cf-text:#172b4d;--jul-cf-muted:#5e6c84;--jul-cf-line:#dfe1e6;--jul-cf-surface:#fff;
--jul-cf-neutral-bg:#ebecf0;--jul-cf-info-bg:#deebff;--jul-cf-success-bg:#e3fcef;--jul-cf-warning-bg:#fff0b3;--jul-cf-danger-bg:#ffebe6;--jul-cf-date-bg:#f4f5f7;
--jul-cf-info-fg:#0747a6;--jul-cf-success-fg:#006644;--jul-cf-warning-fg:#974f0c;--jul-cf-danger-fg:#bf2600}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--jul-cf-text:#dfe1e6;--jul-cf-muted:#9fadbc;--jul-cf-line:#3b4754;--jul-cf-surface:#1d2125;
--jul-cf-neutral-bg:#2c333a;--jul-cf-info-bg:#1c3a5e;--jul-cf-success-bg:#1c3d2f;--jul-cf-warning-bg:#4a3d12;--jul-cf-danger-bg:#4d2321;--jul-cf-date-bg:#2c333a;
--jul-cf-info-fg:#85b8ff;--jul-cf-success-fg:#7ee2b8;--jul-cf-warning-fg:#f8e08e;--jul-cf-danger-fg:#ff8f73}}
:root[data-theme="dark"]{--jul-cf-text:#dfe1e6;--jul-cf-muted:#9fadbc;--jul-cf-line:#3b4754;--jul-cf-surface:#1d2125;
--jul-cf-neutral-bg:#2c333a;--jul-cf-info-bg:#1c3a5e;--jul-cf-success-bg:#1c3d2f;--jul-cf-warning-bg:#4a3d12;--jul-cf-danger-bg:#4d2321;--jul-cf-date-bg:#2c333a;
--jul-cf-info-fg:#85b8ff;--jul-cf-success-fg:#7ee2b8;--jul-cf-warning-fg:#f8e08e;--jul-cf-danger-fg:#ff8f73}
[data-mention-kind="confluence.status"],[data-mention-kind="confluence.date"]{display:inline-block;padding:0 8px;margin:0 1px;border-radius:4px;font-size:13px;line-height:20px;font-weight:600;cursor:pointer;white-space:nowrap;color:var(--jul-cf-text);background:var(--jul-cf-neutral-bg)}
[data-mention-kind="confluence.status"][data-mention-id="in-progress"]{background:var(--jul-cf-info-bg);color:var(--jul-cf-info-fg)}
[data-mention-kind="confluence.status"][data-mention-id="done"]{background:var(--jul-cf-success-bg);color:var(--jul-cf-success-fg)}
[data-mention-kind="confluence.status"][data-mention-id="at-risk"]{background:var(--jul-cf-warning-bg);color:var(--jul-cf-warning-fg)}
[data-mention-kind="confluence.status"][data-mention-id="blocked"]{background:var(--jul-cf-danger-bg);color:var(--jul-cf-danger-fg)}
[data-mention-kind="confluence.date"]{background:var(--jul-cf-date-bg)}
[data-chip-popover]{display:flex;flex-direction:column;gap:6px;padding:8px;min-width:160px;border:1px solid var(--jul-cf-line);border-radius:8px;background:var(--jul-cf-surface);color:var(--jul-cf-text);box-shadow:0 4px 16px rgba(0,0,0,.14);font-size:13px}
[data-chip-popover] button{text-align:left;padding:4px 8px;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;cursor:pointer}
[data-chip-popover] button:hover,[data-chip-popover] button:focus-visible{background:var(--jul-cf-neutral-bg)}
[data-decision-toggle]{display:inline-flex;align-items:center;gap:4px;padding:0 8px;border:1px solid var(--jul-cf-line);border-radius:999px;background:var(--jul-cf-surface);color:var(--jul-cf-text);font-size:13px;line-height:20px;cursor:pointer}
[data-decision-toggle][data-decided="true"]{background:var(--jul-cf-success-bg);color:var(--jul-cf-success-fg);border-color:transparent}
[data-decision-toggle]:disabled{cursor:default;opacity:.7}
[data-type="decision"]{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:8px;align-items:start}
[data-type="decision"]>[data-jul-editor-children]{grid-column:1/-1}
[data-type="decision"][data-decided="true"]>[data-jul-editor-children],[data-type="decision"][data-decided="true"]>[data-jul-editor-content]{color:var(--jul-cf-muted)}
[data-jul-child-pages],[data-jul-page-include]{margin:8px 0;padding:12px 14px;border:1px solid var(--jul-cf-line);border-radius:8px;background:var(--jul-cf-surface);color:var(--jul-cf-text);font-size:15px;line-height:24px}
[data-child-pages-head]{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}
[data-child-pages-depth] select{font:inherit;font-size:13px;color:inherit;background:transparent;border:1px solid var(--jul-cf-line);border-radius:4px;padding:2px 4px}
[data-child-pages-status],[data-include-status]{margin:4px 0 0;font-size:13px;color:var(--jul-cf-muted)}
[data-child-pages-status="error"],[data-include-status="error"],[data-include-status="forbidden"],[data-include-status="not-found"],[data-include-status="cycle"],[data-include-status="self"]{color:var(--jul-cf-danger-fg)}
[data-child-pages-list]{margin:6px 0 0;padding:0;list-style:none}
[data-child-pages-list] li{padding:2px 0;font-size:15px}
[data-child-pages-list] li[data-depth="2"]{padding-left:16px}
[data-child-pages-list] li[data-depth="3"]{padding-left:32px}
[data-child-pages-list] a{color:var(--jul-cf-info-fg)}
[data-include-title]{display:block;font-weight:600}
[data-include-excerpt]{margin:4px 0 0;white-space:pre-wrap;color:var(--jul-cf-muted)}
[data-include-form]{display:flex;align-items:center;gap:6px;margin-bottom:8px;font-size:13px}
[data-include-form] input{font:inherit;font-size:13px;color:inherit;background:transparent;border:1px solid var(--jul-cf-line);border-radius:4px;padding:2px 6px}
[data-include-form] input[aria-invalid="true"]{border-color:var(--jul-cf-danger-fg)}
`;
