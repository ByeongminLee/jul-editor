import type { Json } from "@jul-editor/core";
import type { ReactNode } from "react";
import { Suspense, useContext, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ErrorBoundary } from "../error-boundary.js";
import { LocaleContext, ReadOnlyContext, useEditorContext } from "../context.js";
import { useEditor, useEditorState } from "../hooks.js";

export function VoidPortals(): ReactNode {
  const ctx = useEditorContext("Editor.Content");
  const entries = useSyncExternalStore(ctx.voidRegistry.subscribe, ctx.voidRegistry.getSnapshot, ctx.voidRegistry.getSnapshot);
  return (
    <>
      {entries.map((entry) => (
        <VoidPortal key={entry.id} id={entry.id} type={entry.type} container={entry.el} />
      ))}
    </>
  );
}

function VoidPortal({ id, type, container }: { id: string; type: string; container: HTMLElement }): ReactNode {
  const ctx = useEditorContext("Editor.Content");
  const locale = useContext(LocaleContext);
  const editor = useEditor();
  const record = useEditorState(
    (state) => state.store.records.get(id),
    (a, b) => a === b,
  );
  const selected = useEditorState((state) => !!state.selection && state.selection.type === "block" && state.selection.ids.includes(id));
  const readOnly = useContext(ReadOnlyContext);

  if (!editor || !record) return null;
  const Renderer = ctx.renderersRef.current[type];
  if (!Renderer) return type === "divider" ? createPortal(<hr />, container) : null;

  const block = { id: record.id, type: record.type, props: record.props };
  // Opts this into core's typing-style merge window (editor.ts's own doc
  // comment) -- a void renderer's own <input> (ImageView's caption/alt,
  // EmbedView's title) calls this on every keystroke; without it each
  // keystroke was its own undo step (one undo restored only the last
  // character instead of the whole edit).
  const updateProps = (patch: Record<string, Json | undefined>) => editor.update((tx) => tx.setProps(id, patch), { mergeable: true });

  return createPortal(
    <ErrorBoundary>
      <Suspense fallback={null}>
        <Renderer block={block} editor={editor} selected={selected} updateProps={updateProps} locale={locale} readOnly={readOnly} />
      </Suspense>
    </ErrorBoundary>,
    container,
  );
}
