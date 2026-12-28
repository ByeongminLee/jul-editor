// createView: renders an EditorState's Store into a single contenteditable
// root and wires up input/IME/mutation handling. Vanilla DOM, framework-free,
// no DOM access at module top level (only inside createView's body). This is
// the real beginning of @jul-editor/core's view layer; later additions extend it,
// they don't replace it.

import { createEmitter } from "../store/emitter.js";
import { attachClipboard } from "./clipboard.js";
import { isInsideVoid, MENTION_ATTR, MENTION_ID_ATTR, MENTION_KIND_ATTR, LABEL_ATTR, MENTION_SHOWN_ATTR } from "./dom.js";
import { setMentionText, displayMention } from "./inline-dom.js";
import { mentionDisplayStatus, onMentionDisplayChange } from "./mention-display.js";
import type { ComposeRef } from "./ime.js";
import type { Extensions, Interaction } from "./interaction.js";
import { attachInteraction, KEEP_SELECTION_ATTRIBUTE } from "./interaction.js";
import { createMarksRef } from "./marks.js";
import type { BlockEls, ViewRenderCtx } from "./render.js";
import { DecorationSet } from "./inline-decorations.js";
import { applyFocusedAttr, renderAll, renderChanged } from "./render.js";
import { applyRootStyle } from "./root-style.js";
import { getCaretRect, writeBlockSelectionAttrs, writeDOMSelection } from "./selection.js";
import { createSuggestionController } from "./suggestion.js";
import type { CommitInfo, CreateViewOptions, View } from "./types.js";

export { applyRootStyle } from "./root-style.js";
export { attachClipboard } from "./clipboard.js";
export type { ClipboardDeps, ClipboardHandle } from "./clipboard.js";
export { createUploadRegistry, dataUrlToFile, performUpload } from "./upload.js";
export type { UploadFn, UploadRegistry, UploadState, UploadContext, UploadResult, PendingUploadInfo } from "./upload.js";
export * from "./dom.js";
export * from "./mention-display.js";
export { buildContentDOM, genericMarkAttrs, plainTextOf, readContentFromDOM, runKey } from "./inline-dom.js";
export type { Decoration, RangeDecoration, WidgetDecoration } from "./inline-decorations.js";
export { isWidgetDecoration } from "./inline-decorations.js";
export { blockWrapperAttrs, renderAll, renderBlock, renderChildren, isVoidSpec } from "./render.js";
export type { BlockEls, ViewRenderCtx, RenderVoidFn } from "./render.js";
export { domFromPoint, getCaretRect, getSelectionRect, pointFromDOM, promoteSelection, readDOMSelection, writeBlockSelectionAttrs, writeDOMSelection } from "./selection.js";
export { syncBlockFromDOM } from "./ime.js";
export type { ComposeRef, SyncDeps } from "./ime.js";
export type { CommitInfo, CreateViewOptions, Dispatch, View } from "./types.js";
export type { Extensions } from "./interaction.js";
export { KEEP_SELECTION_ATTRIBUTE } from "./interaction.js";
export { comboFromEvent, currentBlockKeymap, dispatchKeymap, isMac } from "./keymap.js";
export type { Keymap, KeymapCtx, KeymapEntry, KeymapFn } from "./keymap.js";
export { currentBlockInputRules, runInputRules } from "./input-rules.js";
export type { InputRuleCtx, InputRuleEntry } from "./input-rules.js";
export { createSuggestionController } from "./suggestion.js";
export type { SuggestionConfig, SuggestionController, SuggestionHandle, SuggestionOpenContext, SuggestionRange, SuggestionState } from "./suggestion.js";
export { activeMarks, consumeInsertMarks, createMarksRef, linkAt, marksAtPoint, textSelectionBlockIds, toggleMarkOrStore } from "./marks.js";
export type { MarksRef } from "./marks.js";
export { createEditor } from "./editor.js";
export type { CreateEditorOptions, Editor } from "./editor.js";
export { collectTextNodes, createHighlightController, HIGHLIGHT_TOKENS, mapRangeToDOM } from "./highlight.js";
export type { CreateHighlightControllerOptions, HighlightController, Highlighter, HighlightRange, HighlightToken, TextNodeSpan } from "./highlight.js";

export function createView(options: CreateViewOptions): View {
  const { element: root, registry, renderVoid } = options;
  let currentState = options.state;

  const blockEls = new Map<string, BlockEls>();
  const compose: ComposeRef = { id: null, active: false, overrideMarks: null, startContent: null, startOffset: null };
  const emitter = createEmitter();
  let interaction: Interaction | undefined;

  const renderCtx: ViewRenderCtx = {
    registry,
    renderVoid,
    blockEls,
    isComposing: (id) => compose.active && compose.id === id,
    placeholder: options.placeholder,
  };

  const decorationSet = new DecorationSet();
  renderCtx.decorations = decorationSet;

  // Host-resolved mention text: redraw the shown text of every mention a lookup changed.
  // A span holding the caret is redrawn once the caret leaves it, so typing is never disturbed.
  const deferredMentions = new Set<HTMLElement>();
  const caretIn = (el: HTMLElement) => {
    const sel = root.ownerDocument.defaultView?.getSelection?.() ?? null;
    return !!sel && el.contains(sel.anchorNode) || !!sel && el.contains(sel.focusNode);
  };
  const shownTextOf = (el: HTMLElement) =>
    displayMention({ type: "mention", attrs: { kind: el.getAttribute(MENTION_KIND_ATTR) ?? "", id: el.getAttribute(MENTION_ID_ATTR) ?? "", label: el.getAttribute(LABEL_ATTR) ?? "" } });
  function refreshMentions(kind?: string, id?: string): void {
    let wrote = false;
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(`[${MENTION_ATTR}]`))) {
      if (kind !== undefined && el.getAttribute(MENTION_KIND_ATTR) !== kind) continue;
      if (id !== undefined && el.getAttribute(MENTION_ID_ATTR) !== id) continue;
      const text = shownTextOf(el);
      const status = mentionDisplayStatus(el.getAttribute(MENTION_KIND_ATTR) ?? "", el.getAttribute(MENTION_ID_ATTR) ?? "");
      if (el.getAttribute(MENTION_SHOWN_ATTR) === text && el.getAttribute("data-state") === status) continue;
      // a name the reader may no longer see goes at once, wherever the caret is
      if (caretIn(el) && (compose.active || (status !== "noAccess" && status !== "deleted"))) {
        deferredMentions.add(el);
        continue;
      }
      setMentionText(el, text);
      wrote = true;
    }
    if (wrote) interaction?.drainMutations(); // our own text writes are not user edits
  }
  const offMentions = onMentionDisplayChange((kind, id) => refreshMentions(kind, id));
  const onSelectionChange = () => {
    if (deferredMentions.size === 0) return;
    for (const el of Array.from(deferredMentions)) {
      if (!root.contains(el)) deferredMentions.delete(el);
      else if (!caretIn(el)) {
        deferredMentions.delete(el);
        setMentionText(el, shownTextOf(el));
        interaction?.drainMutations();
      }
    }
  };
  root.ownerDocument.addEventListener("selectionchange", onSelectionChange);

  // Read-only mode. The root stops being editable (contenteditable=false), so the browser itself
  // produces no typing, paste, cut, drop or IME. The guard below also swallows the events a
  // programmatic or keyboard path could still raise, so no edit reaches the model. Selection,
  // copy, links and remote commits (setState) are not blocked.
  let readOnly = options.readOnly ?? false;
  function applyEditability(): void {
    if (readOnly) {
      root.setAttribute("contenteditable", "false");
      root.setAttribute("aria-readonly", "true");
      root.setAttribute("tabindex", "0"); // a non-editable root is not focusable by itself; keeps keyboard users able to reach it
    } else {
      root.setAttribute("contenteditable", "true");
      root.removeAttribute("aria-readonly");
      root.removeAttribute("tabindex");
    }
  }
  // Keys that still do their job read-only: caret/selection movement, Escape, select-all and copy.
  // Everything else stops here, so Tab and Enter keep their default focus behaviour.
  const READ_ONLY_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Escape"]);
  function blockWhileReadOnly(e: Event): void {
    if (!readOnly) return;
    if (e.type === "keydown") {
      const ke = e as KeyboardEvent;
      if (READ_ONLY_KEYS.has(ke.key) || ((ke.metaKey || ke.ctrlKey) && /^[ac]$/i.test(ke.key))) return;
      e.stopImmediatePropagation(); // no preventDefault: default focus/scroll behaviour stays
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function render(forceIds?: ReadonlySet<string>): void {
    renderCtx.forceIds = forceIds;
    renderAll(root, currentState.store, renderCtx);
    renderCtx.forceIds = undefined;
    interaction?.drainMutations(); // drop mutation records our own render just generated
  }

  // the commit-driven hot path (runDispatch/runDispatchSystem/setState)
  // no longer walks the whole document every time -- `changedIds` (from
  // store/store.ts's commitPatch) says exactly which blocks + ancestors were
  // touched, so `renderChanged` visits only those. `changedIds === undefined`
  // means the caller has no such set at all (setDoc's `view.setState(state)`,
  // a fresh unrelated store) -- fall back to a full render there, same as
  // before this task. An empty (but defined) Set means a genuine no-op
  // commit (nothing changed) -- skip rendering entirely.
  function renderCommit(changedIds: ReadonlySet<string> | undefined): void {
    if (!changedIds) {
      render();
      return;
    }
    if (changedIds.size === 0) return;
    renderChanged(root, currentState.store, renderCtx, changedIds);
    interaction?.drainMutations();
  }

  // a background/system commit (an upload resolving, undo/redo, setDoc)
  // must never steal the DOM selection away from wherever the user actually
  // is -- another input, another editor instance on the page -- just because
  // THIS editor's state changed. `requireFocus` gates the actual DOM
  // selection write on the root either already holding focus or already
  // holding the live DOM selection; `writeBlockSelectionAttrs` (a presence
  // attribute only, no DOM selection involved) always still runs so the
  // model-level selection stays queryable/styleable either way.
  let restoreOnKeyboardFocus = false;
  function restoreSelection(opts: { requireFocus?: boolean } = {}): void {
    writeBlockSelectionAttrs(blockEls, currentState.selection, currentState.store, registry); // presence-only attr, safe even mid-composition
    // FOCUSED_ATTR tracks a collapsed text caret's own block -- a
    // selection-only change (arrow keys, a click) never touches `changedIds`,
    // so this must run on every selection restore, not just a content commit.
    const sel = currentState.selection;
    applyFocusedAttr(renderCtx, sel?.type === "text" && sel.anchor.blockId === sel.focus.blockId && sel.anchor.offset === sel.focus.offset ? sel.anchor.blockId : null);
    if (compose.active) return; // never touch DOM selection while composing
    const active = root.ownerDocument.activeElement;
    if (active instanceof Element && !root.contains(active) && active.closest(`[${KEEP_SELECTION_ATTRIBUTE}]`)) {
      restoreOnKeyboardFocus = true;
      return;
    }
    if (currentState.selection?.type === "block") {
      clearNativeHighlight();
      return;
    }
    if (!currentState.selection) {
      if (root.contains(root.ownerDocument.activeElement)) clearNativeHighlight();
      return;
    }
    if (currentState.selection.type !== "text") return;
    if (opts.requireFocus) {
      const doc = root.ownerDocument;
      const domSel = doc.defaultView?.getSelection?.() ?? null;
      const selectionInRoot = !!domSel?.anchorNode && root.contains(domSel.anchorNode);
      if (!root.contains(doc.activeElement) && !selectionInRoot) return;
    }
    // only mark the next selectionchange as "our own write" to
    // ignore when we're actually ABOUT to write one -- writeDOMSelection
    // itself no-ops for a non-'text' selection (block/cells/null have no DOM
    // correlate), so suppressing unconditionally here previously ate the
    // NEXT real, externally-caused selectionchange too (found via a table
    // cells-selection test: clicking into a different cell right after a
    // cells-selection dispatch never reached onDocumentSelectionChange at
    // all, since this call's own suppress flag -- set for a write that never
    // happened -- silently swallowed the click's genuine event instead).
    // writeDOMSelection can ALSO now no-op for a 'text' selection (the
    // live DOM already maps to it) -- same bug, same fix, so the suppress
    // call moves inside writeDOMSelection's own `beforeWrite` seam, firing
    // only immediately before a real native selection write actually happens.
    if (!interaction?.isPointerSelecting()) writeDOMSelection(root, currentState.selection, () => interaction?.suppressOwnWrite());
  }

  // A block or null selection has no DOM correlate, but the native selection it replaced (a partial text
  // range before Mod-a, a drag that ran onto a void) would otherwise stay painted next to the block
  // outlines. Collapse it to its focus, keeping focus (and the keyboard/clipboard target) in the
  // root. A drag still in progress is left alone: the browser is extending it.
  function clearNativeHighlight(): void {
    if (interaction?.isPointerSelecting()) return;
    const domSel = root.ownerDocument.defaultView?.getSelection?.() ?? null;
    if (!domSel || domSel.rangeCount === 0 || domSel.isCollapsed || !domSel.focusNode) return;
    if (!root.contains(domSel.anchorNode) || !root.contains(domSel.focusNode)) return;
    interaction?.suppressOwnWrite();
    // Never park the caret inside a void's non-editable UI (a drag that ended on a chart's labels).
    if (isInsideVoid(domSel.focusNode) && !isInsideVoid(domSel.anchorNode)) domSel.collapse(domSel.anchorNode!, domSel.anchorOffset);
    else domSel.collapse(domSel.focusNode, domSel.focusOffset);
  }

  function runDispatch(build: Parameters<CreateViewOptions["dispatch"]>[0]) {
    const result = options.dispatch(build);
    currentState = result.state;
    renderCommit(result.changedIds);
    restoreSelection();
    emitter.emit({ state: currentState, changedIds: result.changedIds });
    return result;
  }

  // Same render/restoreSelection/emit follow-up as runDispatch, but through
  // `dispatchSystem` (falls back to the regular `dispatch` when the caller
  // didn't supply one -- see CreateViewOptions.dispatchSystem's doc comment).
  function runDispatchSystem(build: Parameters<CreateViewOptions["dispatch"]>[0]) {
    const result = (options.dispatchSystem ?? options.dispatch)(build);
    currentState = result.state;
    renderCommit(result.changedIds);
    restoreSelection({ requireFocus: true });
    emitter.emit({ state: currentState, changedIds: result.changedIds });
    return result;
  }

  // A bare createView (no createEditor) still needs a real (if empty) set of
  // extension registries -- the interaction layer always reads one.
  const extensions: Extensions =
    options.extensions ??
    {
      keymaps: [],
      inputRules: [],
      marksRef: createMarksRef(),
      onLinkRequest: async () => (typeof window === "undefined" ? null : window.prompt("Link URL", "")),
      suggestions: createSuggestionController({ getState: () => currentState, dispatch: runDispatch, getCaretRect }),
    };

  const onPointerFocus = () => { restoreOnKeyboardFocus = false; };
  const onRootFocus = (event: FocusEvent) => {
    if (event.target !== root || !restoreOnKeyboardFocus) return;
    restoreOnKeyboardFocus = false;
    restoreSelection();
  };
  root.addEventListener("pointerdown", onPointerFocus, true);
  root.addEventListener("focus", onRootFocus);

  applyRootStyle(root);
  applyEditability();
  root.setAttribute("data-jul-editor-root", "");
  root.setAttribute("role", "textbox");
  root.setAttribute("aria-multiline", "true");

  render();
  restoreSelection();

  // Registered before attachInteraction/attachClipboard, so in the capture phase this runs first
  // on the root and can stop those handlers.
  for (const type of ["beforeinput", "compositionstart", "paste", "cut", "drop", "dragover", "keydown"]) root.addEventListener(type, blockWhileReadOnly, true);

  interaction = attachInteraction({
    root,
    registry,
    blockEls,
    compose,
    extensions,
    getState: () => currentState,
    runDispatch,
    render,
    restoreSelection,
    onHistory: options.onHistory,
  });

  const clipboard = attachClipboard({
    root,
    registry,
    getState: () => currentState,
    runDispatch,
    runDispatchSystem,
    onUpload: options.onUpload,
    uploadMode: options.uploadMode,
    createFileBlock: options.createFileBlock,
    rehostExternalImages: options.rehostExternalImages,
    marksRef: extensions.marksRef,
    pasteUrlInterceptors: extensions.pasteUrlInterceptors,
  });

  return {
    getState: () => currentState,
    setState(state, changedIds, opts) {
      currentState = state;
      renderCommit(changedIds);
      // NOTE: unlike dispatchSystem, this generic setState is also the
      // path commitAndSync uses for every ordinary programmatic command
      // (editor.update/commands.*, always genuinely interactive) as well as
      // undo/redo/setDoc -- gating it on focus would silently drop the DOM
      // selection write those commands' own callers (and every test that
      // positions a selection with editor.update before dispatching a real
      // DOM key/input event) depend on. dispatchSystem is the one path a
      // truly background/system commit (e.g. an upload finishing) actually
      // takes, so the focus guard lives there instead (see its own call).
      restoreSelection(opts?.requireFocus ? { requireFocus: true } : undefined);
      emitter.emit({ state: currentState, changedIds: changedIds ?? new Set() });
    },
    onCommit: (listener: (info: CommitInfo) => void) => emitter.onCommit(listener),
    isReadOnly: () => readOnly,
    setReadOnly(next) {
      if (next === readOnly) return;
      // Land any composition already in progress while it is still editable, so the lock never
      // strands half a composed word in the DOM only.
      if (next) interaction?.flush();
      readOnly = next;
      applyEditability();
    },
    flushPendingComposition() {
      interaction?.flush();
    },
    isComposing: (blockId) => renderCtx.isComposing(blockId),
    setDecorations(key, decorations) {
      const affected = decorationSet.set(key, decorations);
      if (affected.size === 0) return;
      renderChanged(root, currentState.store, renderCtx, affected);
      interaction?.drainMutations();
      // a rebuilt block lost its DOM selection nodes; rewrite from the model, but never steal focus
      restoreSelection({ requireFocus: true });
    },
    getDecorations: (key) => decorationSet.get(key),
    getUploadState: (blockId) => clipboard.uploadRegistry.get(blockId),
    retryUpload: (blockId) => clipboard.retryUpload(blockId),
    insertFiles: (files) => (readOnly ? [] : clipboard.insertFiles(files)),
    attachUpload: (blockId, file) => (readOnly ? false : clipboard.attachUpload(blockId, file)),
    getUploadPreview: (id) => clipboard.uploadRegistry.getPreview(id),
    getPendingUploads: () => clipboard.getPendingUploads(),
    uploadPending: () => clipboard.uploadPending(),
    onUpload: (listener) => clipboard.uploadRegistry.onChange(listener),
    destroy() {
      offMentions();
      root.ownerDocument.removeEventListener("selectionchange", onSelectionChange);
      interaction?.destroy();
      root.removeEventListener("pointerdown", onPointerFocus, true);
      root.removeEventListener("focus", onRootFocus);
      clipboard.destroy();
      // a void block's own renderVoid cleanup (React portal unmount, an
      // app-registered listener, ...) otherwise never runs when the editor
      // itself is torn down -- only individual block removal (renderAll's
      // prune) called voidDestroy before this fix.
      for (const els of blockEls.values()) els.voidDestroy?.();
      blockEls.clear();
      root.removeAttribute("contenteditable");
      root.removeAttribute("aria-readonly");
      root.removeAttribute("tabindex");
      root.removeAttribute("data-jul-editor-root");
      root.removeAttribute("role");
      root.removeAttribute("aria-multiline");
      for (const type of ["beforeinput", "compositionstart", "paste", "cut", "drop", "dragover", "keydown"]) root.removeEventListener(type, blockWhileReadOnly, true);
    },
  };
}
export { addPasteUrlInterceptor } from "./embed-paste.js";
export type { PasteUrlContext, PasteUrlInterceptor } from "./embed-paste.js";
