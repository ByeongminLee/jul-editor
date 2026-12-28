import type { Doc, Editor as CoreEditor } from "@jul-editor/core";
import { createEditor, toJSON } from "@jul-editor/core";
import type { ReactNode } from "react";
import { useContext, useEffect, useRef } from "react";
import { ReadOnlyContext, useEditorContext } from "../context.js";
import { VoidPortals } from "./void-portals.js";

export interface EditorContentProps {
  className?: string;
  "aria-label"?: string;
}

export function EditorContent({ className, "aria-label": ariaLabel }: EditorContentProps): ReactNode {
  const ctx = useEditorContext("Editor.Content");
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<CoreEditor | null>(null);
  // Set right before WE call `editor.setDoc()` (the controlled-reset
  // effect below) and cleared by the very next "change" event it
  // synchronously triggers -- lets that one listener tell "the user just
  // edited" apart from "we just reset from `value`" without needing a core
  // API change (setDoc has no way to mark its own change event as external).
  const suppressNextChangeRef = useRef(false);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const editor = ctx.externalEditor ?? createEditor({
      element,
      registry: ctx.registry,
      defaultValue: ctx.initialDocRef.current,
      renderVoid: (block, container) => ctx.voidRegistry.register(block.id, block.type, container),
      // Preserve the original string result while allowing durable URL + asset metadata.
      onUpload: ctx.onUploadRef.current ? (file, context) => Promise.resolve(ctx.onUploadRef.current!(file, context)).then(result => typeof result === "string" ? {src: result} : result) : undefined,
      ...ctx.uploadOptionsRef.current,
      // `<Editor placeholder>` was never threaded through to
      // core at all -- read once here, same "initial config" convention as
      // onUpload/registry above (core's own render context has no live
      // setter for this).
      placeholder: ctx.placeholderRef.current,
      readOnly: ctx.readOnlyRef.current,
    });
    ctx.rootRef.current = editor.getRoot();
    const unuse = ctx.plugins.map((plugin) => editor.use(plugin));
    editorRef.current = editor;
    ctx.lastEmittedDocRef.current = ctx.externalEditor ? editor.getDoc() : ctx.initialDocRef.current;
    ctx.store.attach(editor);
    // Selection-only commits keep the same store object: they update
    // hook subscribers but are not document changes, so they skip getDoc()
    // and never reach onChange (a caret move must not re-render a
    // controlled parent).
    let lastStore = editor.getState().store;
    // Pending stored marks (Bold at a collapsed caret) change without a
    // commit; re-run the hook selectors so the toolbar shows them pressed.
    const offMarks = editor.on("marks", () => ctx.store.notify());
    const off = editor.on("change", (state) => {
      ctx.store.setState(state);
      if (state.store === lastStore) return;
      lastStore = state.store;
      const doc = editor.getDoc();
      ctx.lastEmittedDocRef.current = doc;
      // A change caused by OUR OWN external `setDoc` (below) must not
      // bounce back out through onChange -- a controlled consumer that
      // stores whatever onChange hands it would otherwise see its own reset
      // reflected back as a "new" change and reset again, forever.
      if (suppressNextChangeRef.current) {
        suppressNextChangeRef.current = false;
        return;
      }
      if (ctx.valueRef.current !== undefined && ctx.onChangeRef.current) {
        ctx.pendingDocsRef.current.add(ctx.valueRef.current); // the prop can still render while this newer edit is pending
        ctx.pendingDocsRef.current.add(doc);
      }
      ctx.onChangeRef.current?.(doc);
    });

    return () => {
      off();
      offMarks();
      for (const unusePlugin of unuse) unusePlugin();
      if (!ctx.externalEditor) editor.destroy();
      ctx.store.detach();
      editorRef.current = null;
      ctx.rootRef.current = null;
    };
    // Mount-once by design: `ctx` (and everything it exposes) is the stable
    // per-<Editor> context value, not a per-render prop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx]);

  // Read-only switch: flips the live core editor (no remount, document and history kept).
  const readOnly = useContext(ReadOnlyContext);
  useEffect(() => {
    editorRef.current?.setReadOnly(readOnly);
  }, [ctx, readOnly]);

  // Controlled reset: re-checked every render (cheap ref reads) rather
  // than through a dependency array, since `value` itself isn't a prop of
  // this component -- it only reaches here via ctx.valueRef.
  useEffect(() => {
    const editor = editorRef.current;
    const value = ctx.valueRef.current;
    if (!editor || value === undefined) return;
    if (value === ctx.lastEmittedDocRef.current) {
      ctx.pendingDocsRef.current = new WeakSet<Doc>();
      return;
    }
    if (ctx.pendingDocsRef.current.has(value)) return; // stale onChange echo; a newer edit already won
    // Re-passing a NEW object that is nonetheless canonically identical
    // to what we last emitted (a consumer that copies the doc via spread/
    // immer/zod-parse/JSON round trip on every onChange) is the same
    // "nothing actually changed" case as the reference check above -- just
    // adopt the new reference as the latest "ours" without resetting, or
    // every such copy would re-trigger a reset -> change -> copy loop.
    if (toJSON(value) === toJSON(ctx.lastEmittedDocRef.current!)) {
      ctx.lastEmittedDocRef.current = value;
      ctx.pendingDocsRef.current = new WeakSet<Doc>();
      return;
    }
    ctx.pendingDocsRef.current = new WeakSet<Doc>();
    suppressNextChangeRef.current = true;
    editor.setDoc(value);
    ctx.lastEmittedDocRef.current = value;
    ctx.store.setState(editor.getState());
  });

  return (
    <div className={className} aria-label={ariaLabel} ref={containerRef}>
      <VoidPortals />
    </div>
  );
}
