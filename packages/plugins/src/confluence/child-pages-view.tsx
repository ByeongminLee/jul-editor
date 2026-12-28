"use client";

// Child pages renderer (void block). Loads through the host adapter with an AbortController so a
// re-render, a depth change or an unmount cancels the request. States: loading, empty, error (with retry),
// and the list. Status is also in text (aria-live), never color alone.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { readOnlyOf } from "../view-props.js";
import type { PluginViewProps } from "../view-props.js";
import { CHILD_PAGE_DEPTHS, readChildPagesDepth } from "./child-pages.js";
import type { ChildPageItem, ChildPagesAdapter } from "./child-pages.js";

export interface ChildPagesViewProps extends PluginViewProps {
  adapter: ChildPagesAdapter;
  className?: string;
}

/** Only relative paths and http(s) links are rendered as anchors; anything else is shown as text. */
export function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  if (/^\/(?!\/)/.test(href)) return href;
  return /^https?:\/\//i.test(href) ? href : undefined;
}

type LoadState = { status: "loading" } | { status: "ready"; items: ChildPageItem[] } | { status: "error" };

export function ChildPagesView({ block, adapter, editor, readOnly, updateProps, locale, className }: ChildPagesViewProps): ReactNode {
  const locked = readOnlyOf(editor, readOnly);
  const depth = readChildPagesDepth(block.props);
  const ko = locale === "ko";
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    adapter.load(block.id, controller.signal).then(
      (items) => { if (!controller.signal.aborted) setState({ status: "ready", items }); },
      () => { if (!controller.signal.aborted) setState({ status: "error" }); },
    );
    return () => controller.abort();
  }, [adapter, block.id, attempt]);

  const visible = useMemo(() => (state.status === "ready" ? state.items.filter((i) => i.depth >= 1 && i.depth <= depth) : []), [state, depth]);
  const labels = ko
    ? { title: "하위 페이지", loading: "불러오는 중", empty: "하위 페이지가 없어요", error: "목록을 불러오지 못했어요", retry: "다시 시도", depth: "깊이", level: (n: number) => `${n}단계` }
    : { title: "Child pages", loading: "Loading", empty: "No child pages", error: "Could not load the list", retry: "Retry", depth: "Depth", level: (n: number) => `Level ${n}` };

  return (
    <section data-jul-child-pages="" data-state={state.status} className={className} aria-labelledby={`${block.id}-title`}>
      <header data-child-pages-head="">
        <strong id={`${block.id}-title`}>{labels.title}</strong>
        {locked || !updateProps ? (
          <span data-child-pages-depth="" data-readonly="">{labels.level(depth)}</span>
        ) : (
          <label data-child-pages-depth="">
            <span>{labels.depth}</span>
            <select
              value={depth}
              aria-label={labels.depth}
              onChange={(e) => updateProps({ depth: Number(e.target.value) === 1 ? undefined : Number(e.target.value) })}
            >
              {CHILD_PAGE_DEPTHS.map((d) => (
                <option key={d} value={d}>{labels.level(d)}</option>
              ))}
            </select>
          </label>
        )}
      </header>
      <div aria-live="polite">
        {state.status === "loading" && <p data-child-pages-status="loading">{labels.loading}</p>}
        {state.status === "error" && (
          <p data-child-pages-status="error" role="alert">
            {labels.error}{" "}
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>{labels.retry}</button>
          </p>
        )}
        {state.status === "ready" && visible.length === 0 && <p data-child-pages-status="empty">{labels.empty}</p>}
        {visible.length > 0 && (
          <ul data-child-pages-list="">
            {visible.map((item) => {
              const href = safeHref(item.href);
              return (
                <li key={item.id} data-depth={item.depth}>
                  {href ? <a href={href}>{item.title}</a> : <span>{item.title}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
