import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { filterThreads } from "../controller.js";
import type { CommentFilter, ThreadView } from "../controller.js";
import { CommentsContext, useComments } from "./context.js";
import { Composer, ThreadCard, anchorTop } from "./panel-parts.js";
import { css } from "./styles.js";

// ---- panel ------------------------------------------------------------------------------------

export interface CommentsClassNames {
  root?: string;
  header?: string;
  filters?: string;
  filter?: string;
  list?: string;
  card?: string;
  cardSelected?: string;
  quote?: string;
  comment?: string;
  author?: string;
  body?: string;
  meta?: string;
  actions?: string;
  button?: string;
  input?: string;
  empty?: string;
  badge?: string;
}

export interface CommentsPanelProps {
  /** "aligned": each card sits next to its anchor (needs the panel to share the editor's
   * scroll container/top); "list": plain stacked list. Default "list". */
  layout?: "list" | "aligned";
  className?: string;
  classNames?: CommentsClassNames;
  style?: CSSProperties;
  /** Only the open/resolved filter bar is hidden when false (default true). */
  showFilters?: boolean;
}

/** The threads side panel: filter bar, new-comment draft, thread cards (replies, edit, delete,
 * resolve/reopen). Clicking a card selects its thread (highlight + scroll to anchor); clicking
 * highlighted text selects the card (see CommentsProvider). */
export function CommentsPanel({ layout = "list", className, classNames, style, showFilters = true }: CommentsPanelProps): ReactNode {
  const ctx = useContext(CommentsContext);
  const c = useComments();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const cardEls = useRef(new Map<string, HTMLDivElement>());
  const [tops, setTops] = useState<Record<string, number>>({});
  const [height, setHeight] = useState(0);
  const cn = classNames ?? {};

  const state = c?.state;
  const visible = useMemo(() => (state ? filterThreads(state.threads, state.filter) : []), [state]);

  // aligned layout: desired top = anchor top, then push down so cards never overlap
  const layoutCards = useCallback(() => {
    const panel = panelRef.current;
    const controller = ctx?.controller;
    if (layout !== "aligned" || !panel || !controller || !state) return;
    const ed = controller.editor;
    const items: Array<{ key: string; view: ThreadView | "draft" }> = [...(state.draft ? [{ key: "__draft", view: "draft" as const }] : []), ...visible.map((v) => ({ key: v.thread.id, view: v }))];
    const next: Record<string, number> = {};
    let cursor = 0;
    for (const { key, view } of items) {
      const want = anchorTop(ed, view, state, panel);
      const h = cardEls.current.get(key)?.offsetHeight ?? 0;
      const top = Math.max(want ?? cursor, cursor);
      next[key] = top;
      cursor = top + h + 8;
    }
    setTops((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    setHeight(cursor);
  }, [layout, ctx, state, visible]);
  useLayoutEffect(layoutCards, [layoutCards]);
  useEffect(() => {
    if (layout !== "aligned" || typeof window === "undefined") return;
    window.addEventListener("resize", layoutCards);
    return () => window.removeEventListener("resize", layoutCards);
  }, [layout, layoutCards]);

  if (!ctx || !c || !state) return null;
  const { controller, labels, formatTime } = ctx;
  const aligned = layout === "aligned";
  const place = (key: string): CSSProperties | undefined => (aligned ? { position: "absolute", left: 0, right: 0, top: tops[key] ?? 0 } : undefined);
  const filters: Array<[CommentFilter, string]> = [
    ["all", labels.filterAll],
    ["open", labels.filterOpen],
    ["resolved", labels.filterResolved],
  ];

  return (
    <div ref={panelRef} className={[cn.root, className].filter(Boolean).join(" ") || undefined} style={{ ...(cn.root ? {} : css.root), ...style }} data-jul-editor-comments-panel="" data-layout={layout}>
      <div className={cn.header} style={css.row}>
        <strong>{labels.title}</strong>
        {showFilters ? (
          <div className={cn.filters} style={css.row} role="tablist">
            {filters.map(([f, text]) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={state.filter === f}
                className={cn.filter}
                style={cn.filter ? undefined : { ...css.btn, fontWeight: state.filter === f ? 700 : 400 }}
                onClick={() => controller.setFilter(f)}
              >
                {text}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className={cn.list} style={aligned ? { position: "relative", minHeight: height } : { display: "flex", flexDirection: "column", gap: 8 }}>
        {state.draft ? (
          <div ref={(el) => void (el ? cardEls.current.set("__draft", el as HTMLDivElement) : cardEls.current.delete("__draft"))} className={cn.card} style={{ ...(cn.card ? {} : css.card), ...place("__draft") }} data-jul-editor-comment-draft="">
            {state.draft.type === "text" ? (
              <div className={cn.quote} style={{ ...css.muted, borderLeft: "3px solid var(--jul-editor-comment-border,rgba(230,160,0,.7))", paddingLeft: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {state.draft.quote}
              </div>
            ) : null}
            <Composer placeholder={labels.placeholderNew} submitLabel={labels.submit} cancelLabel={labels.cancel} autoFocus classNames={cn} onSubmit={(b) => void controller.submitDraft(b)} onCancel={() => controller.cancelDraft()} />
            {state.error ? (
              <div role="alert" className={cn.badge} style={css.muted}>
                {labels.createFailed}
              </div>
            ) : null}
          </div>
        ) : null}
        {visible.map((v) => (
          <ThreadCard
            key={v.thread.id}
            view={v}
            selected={state.selectedThreadId === v.thread.id}
            controller={controller}
            classNames={cn}
            labels={labels}
            formatTime={formatTime}
            style={place(v.thread.id)}
            cardRef={(el) => void (el ? cardEls.current.set(v.thread.id, el) : cardEls.current.delete(v.thread.id))}
          />
        ))}
        {visible.length === 0 && !state.draft ? (
          <div className={cn.empty} style={css.muted}>
            {labels.empty}
          </div>
        ) : null}
      </div>
    </div>
  );
}
