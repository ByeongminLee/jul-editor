import type { ReactNode } from "react";
// <Editor.MentionMenu>: '@'-triggered mention menu.
//
// Two modes:
//  - `kinds` (host kinds, e.g. person/page/issue/file/event/date): results are
//    grouped by kind, Tab cycles a kind filter (All, then each kind), and every
//    query is searched with an AbortSignal (see mention-kinds.ts).
//  - `onSearch` (legacy user/post, the citation tag kind): Tab toggles user/post.
// Core's `registerSuggestion` only matches one trigger character, so both
// modes share the one '@' trigger.
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { LabelsContext, useEditorContext } from "../context.js";
import { useSuggestion } from "./use-suggestion.js";
import type { UseSuggestionResult } from "./use-suggestion.js";
import type { MentionItem, MentionKindSpec, SuggestionMenuClassNames } from "./types.js";
import { registerMentionKinds } from "./mention-chip.js";
import { selectMentionItem } from "./mention-select.js";
import { createKindSearch } from "./mention-kinds.js";
import type { KindSearch } from "./mention-kinds.js";

export type { MentionItem, MentionKindSpec };

export interface MentionMenuRenderArgs {
  items: MentionItem[];
  /** Kind ids that failed for the current query. */
  failedKinds?: readonly string[];
  activeIndex: number;
  loading: boolean;
  /** "user" | "post" in legacy mode; the filtered kind id (or "all") in `kinds` mode. */
  kind: string;
  /** `kind`'s localized display text ("User"/"Post", "사용자"/"게시물"
   * under `<Editor locale="ko">`) -- from `<Editor labels>`'s
   * `mentionUser`/`mentionPost`. In `kinds` mode, the kind's label or "All". */
  kindLabel: string;
  rect: DOMRect | null;
  getListboxProps: UseSuggestionResult<MentionItem>["getListboxProps"];
  getOptionProps: UseSuggestionResult<MentionItem>["getOptionProps"];
}

export interface MentionMenuProps {
  /** Legacy user/post search. Use `kinds` for host-defined kinds. */
  onSearch?: (query: string, kind: "user" | "post") => Promise<MentionItem[]>;
  /** Host-defined mention kinds. Takes precedence over `onSearch`. */
  kinds?: MentionKindSpec[];
  /** The trigger character. Default '@'. */
  char?: string;
  className?: string | SuggestionMenuClassNames;
  children?: (args: MentionMenuRenderArgs) => ReactNode;
}

export function MentionMenu({ onSearch, kinds, char = "@", className, children }: MentionMenuProps): ReactNode {
  useEditorContext("Editor.MentionMenu");
  const labels = useContext(LabelsContext);
  const [kind, setKind] = useState<"user" | "post">("user");
  const [filter, setFilter] = useState<string | null>(null);
  const [search] = useState<KindSearch>(() => createKindSearch());
  const kindsRef = useRef<MentionKindSpec[]>(kinds ?? []);
  kindsRef.current = kinds ?? [];
  const kindsKey = (kinds ?? []).map((k) => k.id).join("|");
  const kindMode = kinds !== undefined;
  // Registered during render (idempotent per kinds list) so the first editor paint already uses the host's chips.
  const registeredKinds = useRef<MentionKindSpec[] | undefined>(undefined);
  if (kinds && registeredKinds.current !== kinds) {
    registeredKinds.current = kinds;
    registerMentionKinds(kinds);
  }

  const legacyItems = useCallback((query: string) => onSearch?.(query, kind) ?? Promise.resolve([]), [onSearch, kind]);
  // Identity is a fetch trigger: a filter change or a new kind list refetches.
  const kindItems = useCallback((query: string) => search.run(kindsRef.current, query, filter), [search, filter, kindsKey]);
  const items = kindMode ? kindItems : legacyItems;

  const onTab = useCallback(() => {
    if (kindMode) {
      const ids = kindsRef.current.map((k) => k.id);
      const order: (string | null)[] = [null, ...ids];
      setFilter((f) => order[(order.indexOf(f) + 1) % order.length] ?? null);
    } else {
      setKind((k) => (k === "user" ? "post" : "user"));
    }
  }, [kindMode]);

  const suggestion = useSuggestion<MentionItem>({ char, items, onSelect: selectMentionItem, onTab });

  // Fresh menu = fresh filter/kind (a leftover toggle from a previous mention
  // shouldn't silently carry over to the next one).
  useEffect(() => {
    if (!suggestion.open) return;
    setKind("user");
    setFilter(null);
    // Only on the closed->open transition.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestion.open]);

  if (!suggestion.open) return null;

  if (kindMode) {
    return renderKindMenu();
  }

  const kindLabel = kind === "user" ? labels.mentionUser : labels.mentionPost;
  const args: MentionMenuRenderArgs = {
    items: suggestion.items,
    activeIndex: suggestion.activeIndex,
    loading: suggestion.loading,
    kind,
    kindLabel,
    rect: suggestion.rect,
    getListboxProps: suggestion.getListboxProps,
    getOptionProps: suggestion.getOptionProps,
  };

  if (children) return <>{children(args)}</>;
  const classes = typeof className === "object" ? className : {};

  return (
    <div className={typeof className === "string" ? className : classes.container} data-jul-editor-mention-menu="" data-jul-editor-mention-kind={kind} data-jul-editor-keep-selection="">
      <div {...suggestion.getListboxProps()} aria-label={kindLabel}>
        {suggestion.items.map((item, i) => (
          <div key={item.id} className={classes.item} data-jul-editor-mention-item="" data-jul-editor-mention-item-kind={item.kind} {...suggestion.getOptionProps(i)}>
            {classes.text ? <span className={classes.text}>{item.label}</span> : item.label}
          </div>
        ))}
      </div>
      <div role="status">
        {suggestion.items.length === 0 && (suggestion.loading
          ? <div className={classes.loading} data-jul-editor-mention-loading="">{labels.mentionLoading}</div>
          : <div className={classes.empty} data-jul-editor-mention-empty="">{labels.mentionNoResults}</div>)}
      </div>
    </div>
  );

  // The kinds-mode markup is built inside the component so it shares the hook state above.
  function renderKindMenu(): ReactNode {
    const list = kindsRef.current;
    const failed = suggestion.loading ? [] : search.failed;
    const rows = suggestion.items;
    const groups: { spec: MentionKindSpec | undefined; kind: string; rows: { item: MentionItem; index: number }[] }[] = [];
    rows.forEach((item, index) => {
      const last = groups[groups.length - 1];
      if (last && last.kind === item.kind) last.rows.push({ item, index });
      else groups.push({ spec: list.find((k) => k.id === item.kind), kind: item.kind, rows: [{ item, index }] });
    });
    const filterLabel = filter === null ? labels.mentionAll : list.find((k) => k.id === filter)?.label ?? filter;
    const classes = typeof className === "object" ? className : {};
    const kindArgs: MentionMenuRenderArgs = {
      items: rows,
      failedKinds: failed,
      activeIndex: suggestion.activeIndex,
      loading: suggestion.loading,
      kind: filter ?? "all",
      kindLabel: filterLabel,
      rect: suggestion.rect,
      getListboxProps: suggestion.getListboxProps,
      getOptionProps: suggestion.getOptionProps,
    };
    if (children) return <>{children(kindArgs)}</>;

    return (
      <div className={typeof className === "string" ? className : classes.container} data-jul-editor-mention-menu="" data-jul-editor-mention-mode="kinds" data-jul-editor-keep-selection="">
        <div data-jul-editor-mention-filter="" role="group" aria-label={labels.mentionListbox}>
          {[null, ...list.map((k) => k.id)].map((id) => (
            <button
              key={id ?? "all"}
              type="button"
              tabIndex={-1}
              aria-pressed={filter === id}
              data-jul-editor-mention-filter-item={id ?? "all"}
              onMouseDown={(e) => {
                e.preventDefault(); // keep focus and selection in the editor
                setFilter(id);
              }}
            >
              {id === null ? labels.mentionAll : list.find((k) => k.id === id)?.label ?? id}
            </button>
          ))}
        </div>
        <div {...suggestion.getListboxProps()} aria-label={labels.mentionListbox}>
          {groups.map((g) => (
            <div key={g.kind} role="group" aria-label={g.spec?.label ?? g.kind} data-jul-editor-mention-group={g.kind}>
              <div aria-hidden="true" className={classes.description}>{g.spec?.label ?? g.kind}</div>
              {g.rows.map(({ item, index }) => (
                <div key={`${item.kind}:${item.id}`} className={classes.item} data-jul-editor-mention-item="" data-jul-editor-mention-item-kind={item.kind} {...suggestion.getOptionProps(index)}>
                  {g.spec?.renderItem ? g.spec.renderItem(item, { active: index === suggestion.activeIndex }) : <span className={classes.text}>{item.label}</span>}
                </div>
              ))}
            </div>
          ))}
        </div>
        <div role="status">
          {rows.length === 0 && (suggestion.loading
            ? <div className={classes.loading} data-jul-editor-mention-loading="">{labels.mentionLoading}</div>
            : failed.length > 0
              ? <div className={classes.empty} data-jul-editor-mention-error="">{labels.mentionError}</div>
              : <div className={classes.empty} data-jul-editor-mention-empty="">{labels.mentionNoResults}</div>)}
          {rows.length > 0 && failed.length > 0 && <div data-jul-editor-mention-error="">{labels.mentionError}</div>}
        </div>
      </div>
    );
  }
}
