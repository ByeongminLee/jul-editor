import type { CommentMarkMode } from "../controller.js";
import type { Editor as CoreEditor } from "@jul-editor/core";
import { useEditor } from "@jul-editor/react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { CommentAdapter } from "../adapter.js";
import { createCommentsController } from "../controller.js";
import type { CommentsCallbacks, CommentsController, CommentsState } from "../controller.js";
import type { CommentAuthor } from "../types.js";
import { EN_COMMENT_LABELS, KO_COMMENT_LABELS } from "./labels.js";
import type { CommentLabels } from "./labels.js";
import { CommentStyles } from "./styles.js";

// ---- context / provider ---------------------------------------------------------------

export const CommentsContext = createContext<{ controller: CommentsController; labels: CommentLabels; formatTime: (ts: number) => string } | null>(null);

export interface CommentsProviderProps extends CommentsCallbacks {
  editor: CoreEditor | null;
  adapter: CommentAdapter;
  /** The current user (a function lets the host return a fresh value without re-creating the controller). */
  author: CommentAuthor | (() => CommentAuthor);
  locale?: "en" | "ko";
  labels?: Partial<CommentLabels>;
  formatTime?: (ts: number) => string;
  /** Inject the highlight stylesheet (default true). Disable to style `[data-mark="comment"]` yourself. */
  injectStyles?: boolean;
  /** "client" (default): the controller writes the mark. "server": the host applies it, so a
   * read-only editor can comment. See CommentMarkMode. */
  markMode?: CommentMarkMode;
  children?: ReactNode;
}

/** Provides the comments controller to the components below. Pass the core editor
 * (e.g. from react's `useEditor()`); use <EditorCommentsProvider> to fetch it from context. */
export function CommentsProvider(props: CommentsProviderProps): ReactNode {
  const { editor, adapter, author, locale, labels, formatTime, injectStyles = true, markMode, children } = props;
  // callbacks/author are read through refs so a new inline function never rebuilds the controller
  const cbRef = useRef(props);
  cbRef.current = props;
  const authorRef = useRef(author);
  authorRef.current = author;

  const [controller, setController] = useState<CommentsController | null>(null);
  useEffect(() => {
    if (!editor) return;
    const c = createCommentsController({
      editor,
      adapter,
      markMode,
      author: () => (typeof authorRef.current === "function" ? authorRef.current() : authorRef.current),
      onThreadCreated: (t) => cbRef.current.onThreadCreated?.(t),
      onThreadUpdated: (t) => cbRef.current.onThreadUpdated?.(t),
      onThreadResolved: (t) => cbRef.current.onThreadResolved?.(t),
      onThreadReopened: (t) => cbRef.current.onThreadReopened?.(t),
      onThreadDeleted: (id) => cbRef.current.onThreadDeleted?.(id),
    });
    setController(c);
    return () => {
      c.destroy();
      setController(null);
    };
  }, [editor, adapter, markMode]);

  // hover tracking by delegation on the editor root (spans are re-created on render, so no per-span listeners)
  useEffect(() => {
    if (!editor || !controller) return;
    const root = editor.getRoot();
    const idAt = (t: EventTarget | null): string | null => (t instanceof Element ? (t.closest("[data-mark-thread-id]")?.getAttribute("data-mark-thread-id") ?? null) : null);
    const over = (e: MouseEvent) => controller.hover(idAt(e.target));
    const leave = () => controller.hover(null);
    const click = (e: MouseEvent) => {
      const id = idAt(e.target);
      if (id && controller.getState().threads.some((v) => v.thread.id === id)) controller.select(id);
    };
    root.addEventListener("mouseover", over);
    root.addEventListener("mouseleave", leave);
    root.addEventListener("click", click);
    return () => {
      root.removeEventListener("mouseover", over);
      root.removeEventListener("mouseleave", leave);
      root.removeEventListener("click", click);
    };
  }, [editor, controller]);

  const value = useMemo(
    () =>
      controller
        ? {
            controller,
            labels: { ...(locale === "ko" ? KO_COMMENT_LABELS : EN_COMMENT_LABELS), ...labels },
            formatTime: formatTime ?? ((ts: number) => new Date(ts).toLocaleString()),
          }
        : null,
    [controller, locale, labels, formatTime],
  );

  return (
    <CommentsContext.Provider value={value}>
      {injectStyles && controller ? <CommentStyles controller={controller} /> : null}
      {children}
    </CommentsContext.Provider>
  );
}

/** Same as CommentsProvider but reads the editor from @jul-editor/react's context. */
export function EditorCommentsProvider(props: Omit<CommentsProviderProps, "editor">): ReactNode {
  const editor = useEditor();
  return <CommentsProvider {...props} editor={editor} />;
}

/** `{controller, state}` or null before the editor is ready. */
export function useComments(): { controller: CommentsController; state: CommentsState } | null {
  const ctx = useContext(CommentsContext); // null until the editor mounted: components render nothing/disabled
  const subscribe = useCallback((l: () => void) => (ctx ? ctx.controller.subscribe(l) : () => {}), [ctx]);
  const get = useCallback(() => (ctx ? ctx.controller.getState() : null), [ctx]);
  const state = useSyncExternalStore(subscribe, get, get);
  return ctx && state ? { controller: ctx.controller, state } : null;
}
