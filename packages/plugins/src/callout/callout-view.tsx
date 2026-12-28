"use client";

// Callout renderer. Two modes, picked by the props the host gives it:
//  - editing (`<Editor renderers>`): mounted into the block's "decorated" slot beside the editable
//    content, so it renders ONLY the chrome (icon button + color/emoji picker) and mirrors
//    `data-callout-color` / `data-callout-icon` onto the block wrapper for host CSS (done by core from
//    calloutBlock.wrapperAttrs);
//  - read-only (`readOnly`): the same slot with a static icon. Given `children` (a host that has no
//    block wrapper of its own), it renders the whole `<aside>` around that body instead.
// Headless like the other plugin views: data attributes + class slots, no inline styles; an
// optional ready-made stylesheet is exported as CALLOUT_CSS (CSS variables per color).
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { PluginViewProps } from "../view-props.js";
import { CALLOUT_COLORS, CALLOUT_DEFAULT_ICONS, readCallout } from "./block.js";

export interface CalloutClassNames {
  container?: string;
  iconButton?: string;
  picker?: string;
  swatch?: string;
  emoji?: string;
}

export interface CalloutViewProps extends PluginViewProps {
  /** Read-only without a block wrapper: the already rendered body. */
  children?: ReactNode;
  className?: string | CalloutClassNames;
  /** Emoji presets in the picker. */
  emojis?: readonly string[];
  /** Replaces the built-in picker (e.g. with a full emoji picker); call `pick(emoji)` to commit. */
  renderPicker?: (api: { current: string; pick: (emoji: string) => void; close: () => void }) => ReactNode;
}

export const DEFAULT_CALLOUT_EMOJIS = ["\u{1F4A1}", "ℹ️", "✅", "⚠️", "\u{1F6AB}", "\u{1F525}", "\u{1F4CC}", "❓", "⭐", "\u{1F4DD}", "\u{1F3AF}", "\u{1F680}"] as const;

function cls(className: CalloutViewProps["className"]): CalloutClassNames {
  return typeof className === "string" ? { container: className } : (className ?? {});
}

export function CalloutView({ block, readOnly, children, className, emojis = DEFAULT_CALLOUT_EMOJIS, renderPicker, updateProps, locale }: CalloutViewProps): ReactNode {
  const { icon, color, resolvedIcon } = readCallout(block.props);
  const classes = cls(className);
  const [picking, setPicking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const ko = locale === "ko";
  useEffect(() => {
    const dialog = picker.current;
    if (!dialog || dialog.contains(dialog.ownerDocument.activeElement)) return;
    const checked = dialog.querySelector<HTMLElement>('[aria-checked="true"]');
    (checked ?? dialog.querySelector<HTMLElement>("button,input,select,textarea,[tabindex]") ?? dialog).focus();
  }, [picking]);

  if (readOnly && children !== undefined) {
    return (
      <aside data-jul-callout="" data-color={color} className={classes.container}>
        <span data-callout-icon="" aria-hidden="true">{resolvedIcon}</span>
        <div data-callout-body="">{children}</div>
      </aside>
    );
  }

  if (readOnly) {
    return (
      <span data-jul-callout-chrome="" data-color={color} className={classes.container}>
        <span data-callout-icon="" aria-hidden="true">{resolvedIcon}</span>
      </span>
    );
  }

  const close = () => {
    setPicking(false);
    trigger.current?.focus();
  };
  const pick = (emoji: string) => {
    updateProps?.({ icon: emoji === CALLOUT_DEFAULT_ICONS[color] ? "" : emoji });
    close();
  };

  return (
    <span data-jul-callout-chrome="" data-color={color} className={classes.container}>
      <button
        type="button"
        ref={trigger}
        data-callout-icon="" data-callout-icon-button=""
        className={classes.iconButton}
        aria-label={ko ? "아이콘 변경" : "Change icon"}
        aria-haspopup="dialog"
        aria-expanded={picking}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setPicking((v) => !v)}
      >
        {resolvedIcon}
      </button>
      {picking && (
        <div ref={picker} data-callout-picker="" role="dialog" aria-label={ko ? "아이콘 변경" : "Change icon"} className={classes.picker}
          tabIndex={-1} onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}>
          {renderPicker ? (
            renderPicker({ current: resolvedIcon, pick, close })
          ) : (
            <>
              <div data-callout-emojis="">
                {emojis.map((emoji) => (
                  <button key={emoji} type="button" className={classes.emoji} data-emoji={emoji} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(emoji)}>
                    {emoji}
                  </button>
                ))}
              </div>
              <div data-callout-colors="" role="radiogroup" aria-label={ko ? "색상" : "Color"}>
                {CALLOUT_COLORS.map((c, i) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    tabIndex={c === color ? 0 : -1}
                    onKeyDown={(e) => {
                      const step = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
                      if (!step) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const count = CALLOUT_COLORS.length;
                      const next = e.currentTarget.parentElement!.children[(i + step + count) % count] as HTMLButtonElement;
                      next.focus();
                      next.click();
                    }}
                    aria-checked={c === color}
                    aria-label={c}
                    data-swatch={c}
                    className={classes.swatch}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => updateProps?.({ color: c === "default" ? undefined : c })}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </span>
  );
}

/** Optional ready-made stylesheet (paste into a <style> or import as text). Everything is a CSS
 * variable so a host theme only overrides colors. Selectors target the live editing DOM
 * (`[data-type="callout"]` wrapper + the mirrored `data-callout-color`) and the read-only
 * `<aside data-jul-callout>`. */
export const CALLOUT_CSS = `
:root{--jul-callout-bg:light-dark(#f5f4f1,#292826);--jul-callout-border:light-dark(#dddcd7,#44413c);
--jul-callout-info-bg:light-dark(#edf4f8,#21313a);--jul-callout-success-bg:light-dark(#edf4ef,#23332a);--jul-callout-warning-bg:light-dark(#fcf3df,#383021);--jul-callout-danger-bg:light-dark(#faedef,#3a272a)}
[data-jul-editor-block][data-type="callout"],aside[data-jul-callout]{position:relative;display:block;padding:12px 16px 12px 44px;border-radius:6px;
background:var(--jul-callout-bg);border:1px solid var(--jul-callout-border)}
[data-type="callout"][data-callout-color="info"],aside[data-jul-callout][data-color="info"]{background:var(--jul-callout-info-bg)}
[data-type="callout"][data-callout-color="success"],aside[data-jul-callout][data-color="success"]{background:var(--jul-callout-success-bg)}
[data-type="callout"][data-callout-color="warning"],aside[data-jul-callout][data-color="warning"]{background:var(--jul-callout-warning-bg)}
[data-type="callout"][data-callout-color="danger"],aside[data-jul-callout][data-color="danger"]{background:var(--jul-callout-danger-bg)}
[data-type="callout"]>[data-jul-editor-decoration]{position:absolute;left:12px;top:10px}
aside[data-jul-callout]>[data-callout-icon]{position:absolute;left:12px;top:12px}
[data-callout-icon-button],:where([data-jul-callout-chrome])>[data-callout-icon]{display:inline-block;padding:0;border:0;background:transparent;font-size:1.2em;line-height:1}
[data-callout-icon-button]{cursor:pointer}
[data-callout-picker]{position:absolute;z-index:10;margin-top:4px;padding:8px;border:1px solid var(--jul-callout-border);border-radius:8px;background:var(--jul-callout-picker-bg,Canvas);color:CanvasText;box-shadow:0 4px 16px rgba(0,0,0,.12)}
[data-callout-emojis]{display:grid;grid-template-columns:repeat(6,1fr);gap:2px}
[data-callout-emojis]>button{border:0;border-radius:5px;background:transparent;font:inherit;cursor:pointer;padding:3px}
[data-callout-emojis]>button:hover{background:var(--jul-callout-bg)}
[data-callout-colors]>[aria-checked="true"]{outline:2px solid currentColor;outline-offset:1px}
[data-callout-colors]{display:flex;gap:6px;margin-top:8px}
[data-callout-colors]>[data-swatch]{width:16px;height:16px;border-radius:50%;border:1px solid var(--jul-callout-border);cursor:pointer}
[data-callout-colors]>[data-swatch="default"]{background:var(--jul-callout-bg)}[data-callout-colors]>[data-swatch="info"]{background:var(--jul-callout-info-bg)}
[data-callout-colors]>[data-swatch="success"]{background:var(--jul-callout-success-bg)}[data-callout-colors]>[data-swatch="warning"]{background:var(--jul-callout-warning-bg)}
[data-callout-colors]>[data-swatch="danger"]{background:var(--jul-callout-danger-bg)}
`;
