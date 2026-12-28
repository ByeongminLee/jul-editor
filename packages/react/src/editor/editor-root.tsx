import type { Block, BlockSpec, Doc, UploadContext, UploadResult, Editor as CoreEditor, InlineSpec, MarkSpec, Registry } from "@jul-editor/core";
import { fromDoc } from "@jul-editor/core";
import type { ComponentType, ReactNode } from "react";
import { Children, isValidElement, useMemo, useRef } from "react";
import type { EditorContextValue, VoidRendererProps } from "../context.js";
import { EditorContext, LabelsContext, LocaleContext, ReadOnlyContext, createEditorStoreShim, createVoidRegistry } from "../context.js";
import type { Labels, Locale } from "../labels.js";
import { resolveLabels } from "../labels.js";
import { buildRegistry, emptyDoc } from "./registry.js";
import type { EditorPluginProps } from "./plugin.js";
import { EditorPlugin } from "./plugin.js";

export interface EditorProps {
  /** Uncontrolled initial doc. Ignored after the first render (matches every
   * other "uncontrolled initial value" convention -- change it via `value`
   * instead if you need a later reset). */
  defaultValue?: Doc;
  /** Controlled external reset: setDoc()s (clearing history/selection) only
   * when this is a *different* Doc than the one this Editor itself last
   * emitted via `onChange` or was reset to -- re-passing the exact object an
   * `onChange` handed you back is the normal controlled-component round trip
   * and must NOT stomp the user's cursor. */
  value?: Doc;
  onChange?: (doc: Doc) => void;
  blocks?: BlockSpec[];
  inlines?: InlineSpec[];
  marks?: MarkSpec[];
  renderers?: Record<string, ComponentType<VoidRendererProps>>;
  /** Bring your own already-constructed core Editor instead of having this
   * component create one. Known limitation (checked again): a
   * "createEditor without an element, then editor.mount(el) later" API was
   * considered here, but isn't a small/additive change -- `element` is
   * captured as a plain constant (not a reassignable/indirected ref) in
   * MANY closures across THREE modules at construction time: view/index.ts's
   * own `root`, view/interaction.ts's event listeners AND its shared
   * document-level `selectionchange` registry (keyed by that same `root`
   * reference), view/clipboard.ts's paste/drop listeners, and
   * editor.ts's own `getBlockAtPoint`/`getBlockRect` closures. Supporting a
   * later "swap in the real element" would mean turning `root` into a
   * mutable, re-pointed reference everywhere it's captured, not just
   * exposing one new method -- out of scope for a minimal fix. So:
   * <Editor.Content> still cannot re-home an external instance's root; this
   * prop wires the instance and its existing root into context for the
   * toolbar, menus, drag handle, and hooks. The caller mounts that element. */
  editor?: CoreEditor;
  onUpload?: (file: File, context: UploadContext) => Promise<string | UploadResult> | string | UploadResult;
  uploadMode?: "immediate" | "deferred";
  createFileBlock?: (file: File) => Block | null;
  rehostExternalImages?: (url: string) => Promise<UploadResult>;
  /** Read-only mode, switchable at runtime without remounting or losing the document. While true
   * the editor refuses every edit (typing, paste, drop, undo/redo, block and table edits) and keeps
   * selection, copy, links and remote changes. Block views see it through `readOnly` on their
   * renderer props and `useReadOnly()`. Default false. */
  readOnly?: boolean;
  /** A text block's placeholder text (e.g. "Type '/' for commands") -- passed
   * straight through to core's `createEditor({placeholder})`. Read once at
   * construction, same "initial config, not live" contract as `onUpload`/
   * `blocks`/`renderers` just above: core's own render context captures it as
   * a plain closed-over value at createView time (view/render.ts), with no
   * live setter to push a later change into -- unlike `locale`/`labels`
   * (pure display strings core never sees), threading this live would need a
   * new core API, out of scope for this fix. */
  placeholder?: string | ((block: Block) => string);
  /** Which built-in-label preset (labels.ts's `EN_LABELS`/
   * `KO_LABELS`) SlashMenu/TurnInto/the toolbar atoms/MentionMenu/
   * CodeBlockView read their default text from. Default 'en'. */
  locale?: Locale;
  /** Per-key overrides on top of `locale`'s preset -- e.g. `{toolbarBold:
   * "굵게"}` alone, with everything else still following `locale`. */
  labels?: Partial<Labels>;
  className?: string;
  children?: ReactNode;
}

export function Editor(props: EditorProps): ReactNode {
  const { defaultValue, value, onChange, blocks, inlines, marks, renderers, editor: externalEditor, onUpload, placeholder, locale, labels, readOnly: readOnlyProp, className, children } = props;
  // Without the prop, an editor made by the host keeps its own mode.
  const readOnly = readOnlyProp ?? externalEditor?.isReadOnly() ?? false;

  const pluginsRef = useRef<EditorPluginProps[] | null>(null);
  if (!pluginsRef.current) pluginsRef.current = Children.toArray(children).flatMap((child) => isValidElement<EditorPluginProps>(child) && child.type === EditorPlugin ? [child.props] : []);
  const plugins = pluginsRef.current;

  // Built ONCE per mount, from whatever `blocks`/`inlines`/`marks`/
  // `renderers` were passed on the FIRST render -- these are effectively
  // part of the "initial document" (same convention as `defaultValue`
  // below), not live config. The idiomatic `<Editor blocks={[callout]}>`
  // (a new array literal every render, same contents) must never recreate
  // the core editor -- a `useMemo` keyed on those arrays' IDENTITY did
  // exactly that on every parent re-render, silently discarding every edit.
  const registryRef = useRef<Registry | undefined>(undefined);
  if (!registryRef.current) registryRef.current = plugins.length
    ? buildRegistry(
      [...plugins.flatMap((plugin) => plugin.blocks ?? []), ...(blocks ?? [])],
      [...plugins.flatMap((plugin) => plugin.inlines ?? []), ...(inlines ?? [])],
      [...plugins.flatMap((plugin) => plugin.marks ?? []), ...(marks ?? [])],
      Object.assign({}, ...plugins.map((plugin) => plugin.renderers), renderers),
    )
    : buildRegistry(blocks, inlines, marks, renderers);
  const registry = registryRef.current;

  const initialDocRef = useRef<Doc | undefined>(undefined);
  if (!initialDocRef.current) initialDocRef.current = value ?? defaultValue ?? emptyDoc();

  const storeRef = useRef<EditorContextValue["store"] | undefined>(undefined);
  if (!storeRef.current) storeRef.current = createEditorStoreShim({ store: fromDoc(initialDocRef.current, registry), selection: null });
  const rootRef = useRef<HTMLElement | null>(null);

  const voidRegistryRef = useRef<EditorContextValue["voidRegistry"] | undefined>(undefined);
  if (!voidRegistryRef.current) voidRegistryRef.current = createVoidRegistry();

  const renderersRef = useRef<Record<string, ComponentType<VoidRendererProps>>>({});
  renderersRef.current = plugins.length ? Object.assign({}, ...plugins.map((plugin) => plugin.renderers), renderers) : (renderers ?? {});
  const onUploadRef = useRef(onUpload);
  onUploadRef.current = onUpload;
  const uploadOptionsRef = useRef({uploadMode: props.uploadMode, createFileBlock: props.createFileBlock, rehostExternalImages: props.rehostExternalImages});
  uploadOptionsRef.current = {uploadMode: props.uploadMode, createFileBlock: props.createFileBlock, rehostExternalImages: props.rehostExternalImages};
  const placeholderRef = useRef(placeholder);
  placeholderRef.current = placeholder;
  // Read when the core editor is created; the live value reaches it through a sync effect in
  // <Editor.Content> (ReadOnlyContext), never through the mount effect's dependencies.
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const lastEmittedDocRef = useRef<Doc | undefined>(undefined);
  const pendingDocsRef = useRef(new WeakSet<Doc>());

  // Locale/labels are pure display strings with no construction
  // cost (unlike blocks/inlines/marks/renderers, frozen at mount since
  // changing them means recreating the whole core editor) -- recomputed
  // whenever `locale`/`labels` themselves change (not frozen at mount) so a
  // consumer CAN flip locale at runtime or pass a fresh `labels={{...}}`
  // object literal every render. Deliberately its OWN context (LabelsContext,
  // provided below), NEVER folded into `contextValue`: that object is what
  // <Editor.Content>'s mount effect depends on, and depending on labels there
  // was exactly the bug (a locale/labels change silently destroyed and
  // recreated the whole core editor, wiping every edit + history).
  const resolvedLabels = useMemo(() => resolveLabels(locale, labels), [locale, labels]);

  // contextValue is stable unless the registry or the external-editor escape
  // hatch change -- every other input above is read fresh through its ref
  // (or, for labels, through the separate LabelsContext), so it never needs
  // to be a dependency here.
  const contextValue = useMemo<EditorContextValue>(
    () => ({
      store: storeRef.current!,
      rootRef,
      plugins,
      pluginSlashItems: plugins.flatMap((plugin) => (plugin.slashItems ?? []).map((item) => ({ id: item.type, ...item }))),
      pluginTurnIntoItems: plugins.flatMap((plugin) => plugin.turnIntoItems ?? []),
      pluginBlockMenuItems: plugins.flatMap((plugin) => plugin.blockMenuItems ?? []),
      voidRegistry: voidRegistryRef.current!,
      registry,
      renderersRef,
      onUploadRef,
      uploadOptionsRef,
      placeholderRef,
      initialDocRef: initialDocRef as { current: Doc },
      valueRef,
      onChangeRef,
      lastEmittedDocRef,
      pendingDocsRef,
      readOnlyRef,
      externalEditor,
    }),
    [registry, externalEditor],
  );

  return (
    <EditorContext.Provider value={contextValue}>
      <LabelsContext.Provider value={resolvedLabels}>
        <LocaleContext.Provider value={locale ?? "en"}>
          <ReadOnlyContext.Provider value={readOnly}>
            <div className={className}>{children}</div>
          </ReadOnlyContext.Provider>
        </LocaleContext.Provider>
      </LabelsContext.Provider>
    </EditorContext.Provider>
  );
}
