"use client";

// Page include renderer (void block). Asks the host adapter for the excerpt. Self-includes are refused
// before the adapter is called; cycles are the host's call (it sees `from`). The excerpt is shown as
// plain text. States: empty (no id yet), loading, forbidden, not found, self or cycle, error (retry), ok.
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { readOnlyOf } from "../view-props.js";
import type { PluginViewProps } from "../view-props.js";
import { PAGE_ID_PATTERN, readPageId } from "./page-include.js";
import type { PageIncludeAdapter, PageIncludeResult } from "./page-include.js";

export interface PageIncludeViewProps extends PluginViewProps {
  adapter: PageIncludeAdapter;
  /** Id of the page this block sits in; a block that points back at it is refused without a request. */
  currentPageId?: string;
  className?: string;
}

type Load = { status: "idle" } | { status: "loading" } | { status: "done"; result: PageIncludeResult } | { status: "error" };

export function PageIncludeView({ block, adapter, currentPageId, editor, readOnly, updateProps, locale, className }: PageIncludeViewProps): ReactNode {
  const locked = readOnlyOf(editor, readOnly);
  const pageId = readPageId(block.props);
  const ko = locale === "ko";
  const [load, setLoad] = useState<Load>({ status: "idle" });
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState(pageId);

  useEffect(() => {
    if (!pageId) return setLoad({ status: "idle" });
    if (pageId === currentPageId) return setLoad({ status: "done", result: { status: "self" } });
    const controller = new AbortController();
    setLoad({ status: "loading" });
    adapter.load(pageId, controller.signal, currentPageId).then(
      (result) => { if (!controller.signal.aborted) setLoad({ status: "done", result }); },
      () => { if (!controller.signal.aborted) setLoad({ status: "error" }); },
    );
    return () => controller.abort();
  }, [adapter, pageId, currentPageId, attempt]);

  // Readers see nothing for an empty include: no hint, no empty box (the hint is for editors).
  if (locked && !pageId) return null;

  const t = ko
    ? { title: "문서 끌어오기", idLabel: "페이지 ID", apply: "적용", empty: "페이지 ID를 넣으면 발췌를 보여줘요", loading: "불러오는 중", forbidden: "이 페이지를 볼 권한이 없어요", notFound: "페이지를 찾을 수 없어요", self: "자기 자신은 끌어올 수 없어요", cycle: "순환 참조라 표시하지 않아요", error: "불러오지 못했어요", retry: "다시 시도", invalid: "영문, 숫자, -, _ 만 쓸 수 있어요" }
    : { title: "Included page", idLabel: "Page ID", apply: "Apply", empty: "Enter a page ID to show its excerpt", loading: "Loading", forbidden: "You do not have permission to view this page", notFound: "Page not found", self: "A page cannot include itself", cycle: "Circular include, not shown", error: "Could not load the page", retry: "Retry", invalid: "Use letters, digits, - and _ only" };

  const commit = () => {
    if (!PAGE_ID_PATTERN.test(draft)) return;
    updateProps?.({ pageId: draft });
  };

  let body: ReactNode;
  if (load.status === "idle") body = <p data-include-status="empty">{t.empty}</p>;
  else if (load.status === "loading") body = <p data-include-status="loading">{t.loading}</p>;
  else if (load.status === "error") body = (
    <p data-include-status="error" role="alert">{t.error} <button type="button" onClick={() => setAttempt((n) => n + 1)}>{t.retry}</button></p>
  );
  else if (load.result.status === "ok") body = (
    <>
      <strong data-include-title="">{load.result.title}</strong>
      <p data-include-excerpt="">{load.result.excerpt}</p>
    </>
  );
  else {
    const message = { forbidden: t.forbidden, "not-found": t.notFound, self: t.self, cycle: t.cycle, error: t.error }[load.result.status];
    body = <p data-include-status={load.result.status} role="status">{message}</p>;
  }

  return (
    <section data-jul-page-include="" data-state={load.status === "done" ? load.result.status : load.status} className={className} aria-label={t.title}>
      {!locked && updateProps && (
        <form
          data-include-form=""
          onSubmit={(e) => {
            e.preventDefault();
            commit();
          }}
        >
          <label>
            <span>{t.idLabel}</span>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} aria-invalid={draft !== "" && !PAGE_ID_PATTERN.test(draft)} />
          </label>
          <button type="submit" disabled={!PAGE_ID_PATTERN.test(draft)}>{t.apply}</button>
          {draft !== "" && !PAGE_ID_PATTERN.test(draft) && <span role="status">{t.invalid}</span>}
        </form>
      )}
      <div aria-live="polite" data-include-body="">{body}</div>
    </section>
  );
}
