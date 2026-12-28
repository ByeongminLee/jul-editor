// createEditor: the vanilla single-root editing facade. Wraps createView with an injected
// createHistory() and a small `commands` convenience surface; createView
// itself stays history-free so a caller that doesn't want
// undo/redo can still use createView directly.

import type { PasteUrlInterceptor } from "./embed-paste.js";
import { attachBuiltinKeymaps } from "./builtins-keymap.js";
import { normalizeDoc } from "../model/canonical.js";
import type { Json } from "../model/types.js";
import { createHistory } from "../store/history.js";
import { applyOp } from "../store/ops.js";
import { fromDoc, toDoc } from "../store/store.js";
import { createTransaction, resolveMoveTarget } from "../store/transaction.js";
import type { Transaction, TransactionResult } from "../store/transaction.js";
import type { EditorState, Store } from "../store/types.js";
import { BLOCK_ATTR, ID_ATTR } from "./dom.js";
import type { Extensions } from "./interaction.js";
import { sameSelection } from "./interaction/selection-compare.js";
import type { InputRuleEntry } from "./input-rules.js";
import { buildDefaultKeymap } from "./keymap.js";
import type { Keymap, KeymapEntry } from "./keymap.js";
import { structuralMove } from "./structural-move.js";
import { canApplyMarks, consumeInsertMarks, createMarksRef } from "./marks.js";
import { blockRect } from "./row-rect.js";
import { getCaretRect, getSelectionRect } from "./selection.js";
import { createSuggestionController } from "./suggestion.js";
import { createView } from "./";
import { createHighlightController } from "./highlight.js";
import { createTableCommands } from "./editor/commands-table.js";
import { createTextCommands } from "./editor/commands-text.js";
import { blockElementAt, createQueryCache } from "./editor/block-queries.js";
import { currentCaret } from "./editor/selection-queries.js";
import { mergeInfo } from "./editor/merge-info.js";
import { DEFAULT_KEYMAP_PRIORITY } from "./editor/types.js";
import type { CreateEditorOptions, Editor, EditorCommandCtx, EditorPlugin, EditorRuntime } from "./editor/types.js";

export type { BlockTypeInfo, CreateEditorOptions, Editor, EditorPlugin } from "./editor/types.js";
// MoveBlockPlacement/MoveBlockTarget now live on
// store/transaction.ts (Transaction.moveBlockTo resolves them against its
// own running store -- needed so moveBlocksTo below can batch several moves
// into a single undo step); re-exported here for existing consumers of
// @jul-editor/core's public surface.
export type { MoveBlockPlacement, MoveBlockTarget } from "../store/transaction.js";

attachBuiltinKeymaps(); // idempotent -- safe to call again if this module is imported more than once

export function createEditor(options: CreateEditorOptions): Editor {
  const { element, registry, renderVoid } = options;
  const history = createHistory(undefined, registry);
  // defaultValue is untrusted input (server-stored JSON, another
  // client's doc, a caller-constructed literal) just like setDoc's `doc`
  // below -- fromDoc itself only trusts its caller (see store/store.ts's own
  // doc comment), so this is the one normalization pass (sanitizeUrl on
  // every href/src, schema defaults, the trailing-cursor-slot invariant for
  // a void-only doc) it actually gets before becoming the live store.
  // Every piece of mutable editor state lives on `ed`; factories read ed.state at call time.
  const ed: EditorRuntime = {
    state: { store: fromDoc(normalizeDoc(options.defaultValue, registry), registry), selection: null },
    readOnly: options.readOnly ?? false,
    applyingRemote: false,
    storedAt: null,
    inCommit: false,
  };

  // The raw history-recording step. This is also handed to createView as its
  // `dispatch` -- when the VIEW's own interaction layer calls it (typing,
  // keydown, IME absorb...), the view's internal runDispatch wrapper already
  // does its own render/restoreSelection/emit right after. A *programmatic*
  // caller (`update`/`commands.*` below) bypasses that wrapper, so those call
  // `commitAndSync` instead, which does the same follow-up via `setState`.
  // one-shot "the interaction layer's NEXT dispatch is a typing burst
  // character" signal -- see Extensions.mergeIntent's own doc comment.
  const mergeIntent = { current: false };

  function dispatch(build: (tx: Transaction) => Transaction, opts?: { mergeable?: boolean }): TransactionResult {
    const before = ed.state;
    const tx = createTransaction(before, registry);
    const result = build(tx).commit();
    const typingIntent = mergeIntent.current;
    mergeIntent.current = false; // one-shot: never leaks into a later, unrelated dispatch
    // Read-only refuses any transaction that would change the document. A selection-only one still
    // goes through (it changes no ops, so it is not refused here).
    if (ed.readOnly && result.changedIds.size > 0) return { state: before, changedIds: new Set<string>(), inverseOps: [] };
    ed.state = result.state;
    if (result.changedIds.size > 0) history.push({ before, after: result.state, changedIds: result.changedIds, inverseOps: result.inverseOps }, mergeInfo(result, typingIntent, opts?.mergeable));
    return result;
  }

  // An upload's own completion patch (fill in src/assetId once onUpload
  // resolves) commits WITHOUT pushing a new undo step -- one undo of the
  // insertion must remove the whole image, not leave an empty-src ghost
  // behind as a second step. Passed to createView as
  // `dispatchSystem`; view/clipboard.ts is the only caller.
  function dispatchSystem(build: (tx: Transaction) => Transaction): TransactionResult {
    const before = ed.state;
    const tx = createTransaction(before, registry);
    const result = build(tx).commit();
    ed.state = result.state;
    // this commit never goes through history.push, but every undo/redo
    // entry already on the stack stores a whole-state snapshot -- one that
    // still contains the block this setProps just touched (e.g. the paste
    // that inserted the still-uploading image) would otherwise replay the
    // PRE-patch props (src "") on a later undo+redo. `dispatchSystem` is only
    // ever called with a single tx.setProps(blockId, patch) (see
    // view/clipboard.ts's beginUpload/rehostExternalImagesIn), so its inverse
    // is always exactly one `setProps` op; patch the same (already-committed,
    // already-normalized) prop values onto snapshots with the same previous source.
    for (const inv of result.inverseOps) {
      if (inv.type !== "setProps") continue;
      const patch: Record<string, Json | undefined> = {};
      for (const k of Object.keys(inv.patch)) patch[k] = result.state.store.records.get(inv.id)?.props[k];
      history.patchSystemProps(inv.id, patch, inv.patch);
    }
    return result;
  }

  function commitAndSync(build: (tx: Transaction) => Transaction, opts?: { mergeable?: boolean; typedChar?: string }): TransactionResult {
    // a programmatic command (a toolbar button's click handler
    // calling `commands.*`/`update` directly) never fires a beforeinput/
    // keydown of its own, so it would otherwise bypass the pending-
    // composition flush every REAL keyboard/input event gets for free --
    // flush first so `build` always sees the composed text already landed.
    view.flushPendingComposition();
    const result = dispatch(build, opts);
    view.setState(result.state, result.changedIds);
    // interaction.ts's own runDispatch wrapper (typing/deleting via the
    // DOM) re-evaluates every open slash/mention suggestion after each
    // commit -- a programmatic commitAndSync (toolbar buttons, `editor.update`)
    // bypasses that wrapper entirely, so it needs the same re-evaluation here.
    extensions.suggestions.notifyTextChange(opts?.typedChar);
    return result;
  }

  // Stored marks (a collapsed-caret Bold) are tied to the caret they were
  // set at: `storedAt` remembers that selection, and the onCommit hook
  // registered right after createView discards them once a commit moves the
  // caret elsewhere (ProseMirror semantics -- a pending Bold must not leak to
  // wherever the user clicks next). Every change outside a commit is
  // announced on `on("marks")` so a toolbar can show it.
  const marksListeners = new Set<(state: EditorState) => void>();
  const marksRef = createMarksRef(() => {
    const current = view.getState();
    ed.storedAt = current.selection;
    if (ed.inCommit) return; // the commit's own emit already notifies every listener
    for (const listener of marksListeners) listener(current);
  });

  const keymaps: KeymapEntry[] = [{ keymap: buildDefaultKeymap(), priority: DEFAULT_KEYMAP_PRIORITY }];
  const inputRules: InputRuleEntry[] = [];
  const onLinkRequest = options.onLinkRequest ?? (async (currentHref) => (typeof window === "undefined" ? null : window.prompt("Link URL", currentHref ?? "")));
  const suggestions = createSuggestionController({ getState: () => view.getState(), dispatch: commitAndSync, getCaretRect, registry, root: element });
  const pasteUrlInterceptors = new Set<PasteUrlInterceptor>();
  const extensions: Extensions = { pasteUrlInterceptors, keymaps, inputRules, suggestions, marksRef, onLinkRequest, mergeIntent };

  function registerKeymap(keymap: Keymap, opts?: { priority?: number }): () => void {
    const entry: KeymapEntry = { keymap, priority: opts?.priority ?? 0 };
    keymaps.push(entry);
    return () => {
      const i = keymaps.indexOf(entry);
      if (i >= 0) keymaps.splice(i, 1);
    };
  }

  function registerInputRule(rule: InputRuleEntry): () => void {
    inputRules.push(rule);
    return () => {
      const i = inputRules.indexOf(rule);
      if (i >= 0) inputRules.splice(i, 1);
    };
  }

  function use(plugin: EditorPlugin): () => void {
    const unregisters: Array<() => void> = [];
    if (plugin.keymap) unregisters.push(registerKeymap(plugin.keymap));
    for (const rule of plugin.inputRules ?? []) unregisters.push(registerInputRule(rule));
    for (const config of plugin.suggestions ?? []) {
      const handle = suggestions.register(config);
      unregisters.push(() => handle.destroy());
    }
    if (plugin.onCommit) unregisters.push(view.onCommit(plugin.onCommit));
    return () => {
      for (const fn of unregisters) fn();
    };
  }

  const queries = createQueryCache({ getView: () => view, registry, marksRef });
  const commandCtx: EditorCommandCtx = { element, registry, rt: ed, history, getView: () => view, extensions, marksRef, commitAndSync };
  const commands: Editor["commands"] = { ...createTextCommands(commandCtx), ...createTableCommands(commandCtx) };

  const view = createView({
    element,
    state: ed.state,
    registry,
    dispatch,
    dispatchSystem,
    renderVoid,
    extensions,
    onHistory: (direction) => (direction === "undo" ? commands.undo() : commands.redo()),
    onUpload: options.onUpload,
    uploadMode: options.uploadMode,
    createFileBlock: options.createFileBlock,
    rehostExternalImages: options.rehostExternalImages,
    placeholder: options.placeholder,
    readOnly: ed.readOnly,
  });

  // P2: view.onCommit already fires for every commit path (runDispatch/
  // runDispatchSystem/setState -- typing, undo/redo, setDoc alike), so
  // hooking here (rather than duplicating that at each call site) covers
  // "after commits that change a codeBlock" and "on mount" (setHighlighter's
  // own initial full scan) both, with a single subscription.
  view.onCommit((info) => {
    if (marksRef.stored === null) return;
    if (ed.applyingRemote) {
      // a collaborator's edit only shifts our caret -- keep the pending marks
      ed.storedAt = info.state.selection;
      return;
    }
    if (sameSelection(info.state.selection, ed.storedAt)) return;
    ed.inCommit = true;
    try {
      marksRef.stored = null;
    } finally {
      ed.inCommit = false;
    }
  });

  const highlightController = createHighlightController({ root: element, registry, getState: () => view.getState(), isComposing: view.isComposing });
  view.onCommit((info) => highlightController.onCommit(info.changedIds));


  return {
    getRoot: () => element,
    getRegistry: () => registry,
    isReadOnly: () => ed.readOnly,
    setReadOnly(next) {
      if (next === ed.readOnly) return;
      // The view lands a composition still in progress before it locks, while `ed.readOnly` is still
      // false here, so that last edit goes through.
      view.setReadOnly(next);
      ed.readOnly = next;
    },
    applyRemote(ops, opts) {
      // land any pending IME text FIRST (its own commit is a normal local one)
      // so the remote ops apply on top of the composed text.
      view.flushPendingComposition();
      const before = ed.state;
      let store: Store = before.store;
      const changedIds = new Set<string>();
      const steps = ops.map((op) => {
        const from = store;
        const r = applyOp(from, op, registry);
        store = r.store;
        for (const id of r.changedIds) changedIds.add(id);
        return { op, before: from, after: store };
      });
      history.rebase(steps);
      if (changedIds.size === 0) return { changedIds };
      const selection = opts?.mapSelection ? opts.mapSelection(before.selection) : before.selection;
      ed.state = { store, selection };
      ed.applyingRemote = true;
      try {
        view.setState(ed.state, changedIds, { requireFocus: true });
      } finally {
        ed.applyingRemote = false;
      }
      extensions.suggestions.notifyTextChange();
      return { changedIds };
    },
    getDoc: () => toDoc(view.getState().store),
    setDoc(doc) {
      // same untrusted-input normalization as the defaultValue above.
      ed.state = { store: fromDoc(normalizeDoc(doc, registry), registry), selection: null };
      history.clear();
      view.setState(ed.state);
      // view.setState's own `changedIds` (undefined here) can't
      // reach the highlight controller as "undefined" through view.onCommit
      // -- its emitter always hands out a real (defaulted-to-empty) Set, so
      // a whole-doc replacement's own codeBlocks would otherwise never get
      // their first highlight pass. Force the full rescan directly instead
      // of widening that Set-typed plumbing just for this one caller.
      highlightController.onCommit(undefined);
      // a whole-doc replacement invalidates any open slash/mention
      // suggestion's tracked block/range just as thoroughly as an undo would.
      extensions.suggestions.notifyTextChange();
    },
    getState: () => view.getState(),
    update: (build, opts) => commitAndSync(build, opts),
    on(event, listener) {
      // "change" and "selection" both fire off the same onCommit stream today
      // (every commit updates both store and selection together) -- kept as
      // two event names because callers reason about them separately.
      if (event === "marks") {
        const wrapped = (state: EditorState) => listener(state, { remote: false });
        marksListeners.add(wrapped);
        return () => {
          marksListeners.delete(wrapped);
        };
      }
      return view.onCommit((info) => listener(info.state, { remote: ed.applyingRemote }));
    },
    onUpload: (listener) => view.onUpload(listener),
    commands,
    registerKeymap,
    registerInputRule,
    openSuggestion(char) {
      if (ed.readOnly || char.length !== 1) return false;
      view.flushPendingComposition();
      const at = currentCaret(view.getState());
      if (!at || suggestions.anyOpen() || !canApplyMarks(ed.state, registry) || view.isComposing(at.blockId)) return false;
      const caret = { blockId: at.blockId, offset: at.offset + char.length };
      const marks = consumeInsertMarks(ed.state, marksRef, at, registry);
      commitAndSync((tx) => tx.insertText(at, char, marks).setSelection({ type: "text", anchor: caret, focus: caret }), { typedChar: char });
      return suggestions.anyOpen();
    },
    registerPasteUrlInterceptor(fn) {
      pasteUrlInterceptors.add(fn);
      return () => { pasteUrlInterceptors.delete(fn); };
    },
    registerSuggestion: (config) => suggestions.register(config),
    use,
    getActiveMarks: queries.getActiveMarks,
    canApplyMarks: () => canApplyMarks(view.getState(), registry),
    getBlockType: queries.getBlockType,
    getCaretRect,
    getSelectionRect,
    getBlockAtPoint(x, y) {
      const el = blockElementAt(element, x, y);
      const id = el?.getAttribute(ID_ATTR);
      return id ? { id, rect: (blockRect(el!) ?? el!.getBoundingClientRect()) as DOMRect } : null; // a row rect is a plain box; callers read only the box fields
    },
    getBlockRect(id) {
      const el = element.querySelector(`[${BLOCK_ATTR}][${ID_ATTR}="${id}"]`);
      return el ? (blockRect(el) as DOMRect | null) : null;
    },
    moveBlockTo(id, target) {
      const resolved = resolveMoveTarget(view.getState().store, registry, id, target);
      if (!resolved) return; // invalid drop (self/descendant/schema) -- silent no-op, no history entry
      commitAndSync((tx) => tx.moveBlock(id, resolved.parentId, resolved.index).setSelection({ type: "block", ids: [id] }));
    },
    moveBlocksTo(ids, target) {
      commitAndSync((tx) => {
        let chained = target;
        for (const id of ids) {
          tx.moveBlockTo(id, chained);
          chained = { targetId: id, placement: "after" };
        }
        return tx.setSelection({ type: "block", ids });
      });
    },
    moveSelectedBlocks(ids, dir) {
      const move = structuralMove(view.getState(), registry, dir === 1 ? "down" : "up", ids, element);
      if (!move) return false;
      return commitAndSync(move).changedIds.size > 0;
    },
    getUploadState: (blockId) => view.getUploadState(blockId),
    retryUpload: (blockId) => view.retryUpload(blockId),
    insertFiles: (files) => view.insertFiles(files),
    attachUpload: (blockId, file) => view.attachUpload(blockId, file),
    getUploadPreview: (id) => view.getUploadPreview(id),
    getPendingUploads: () => view.getPendingUploads(),
    uploadPending: () => view.uploadPending(),
    setDecorations: (key, decorations) => view.setDecorations(key, decorations),
    getDecorations: (key) => view.getDecorations(key),
    registerHighlighter(highlighter) {
      highlightController.setHighlighter(highlighter);
      return () => highlightController.setHighlighter(null);
    },
    destroy() {
      pasteUrlInterceptors.clear();
      highlightController.destroy();
      suggestions.destroy();
      view.destroy();
    },
  };
}
