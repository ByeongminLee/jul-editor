import type { Doc, Editor } from "@jul-editor/core";
import { coreRegistry } from "@jul-editor/core";
import { applyDecisions } from "../apply-decisions.js";
import type { ChangeDecision } from "../apply-decisions.js";
import { reconcileDoc } from "../reconcile-doc.js";
import { createCompute } from "./compute.js";
import { createControl } from "./control.js";
import { DEFAULT_EDITOR_SUGGESTION_LABELS } from "./labels-css.js";
import { createSuggestionState } from "./state.js";
import type { EditorSuggestions, EditorSuggestionsOptions } from "./types.js";

export function createEditorSuggestions(editor: Editor, initialProposed: Doc | null, opts: EditorSuggestionsOptions = {}): EditorSuggestions {
  const registry = opts.registry ?? editor.getRegistry() ?? coreRegistry;
  const perspective = opts.perspective ?? "base";
  const key = opts.decorationKey ?? "jul-suggestions";
  const labels = { ...DEFAULT_EDITOR_SUGGESTION_LABELS, ...opts.labels };
  const showControls = opts.controls !== false;
  const state = createSuggestionState(initialProposed);
  const root = editor.getRoot();
  const doc0 = root.ownerDocument;

  // the diff always runs before -> after: base: editor -> suggestion; proposed: original -> editor
  const sides = (): { before: Doc; after: Doc } | null => {
    if (!state.other) return null;
    const mine = editor.getDoc();
    return perspective === "base" ? { before: mine, after: state.other } : { before: state.other, after: mine };
  };

  const ui = createControl({ root, doc0, state, labels, showControls, decide: (kind, ids) => decide(kind, ids) });
  ui.attach();
  const compute = createCompute({ editor, state, ui, registry, perspective, key, opts, showControls, sides });

  // accept/reject of one or several changes. `resolve` is the "before" document with exactly the
  // listed changes decided and every other change left as it is:
  //   accept: others stay REJECTED (before + these changes);  reject: others stay ACCEPTED (after - these changes)
  // Which document that result replaces depends on the perspective (see the header comment).
  function decide(kind: ChangeDecision, ids: readonly string[]): void {
    const s = sides();
    if (!s || !state.other || ids.length === 0) return;
    const map: Record<string, ChangeDecision> = {};
    for (const id of ids) map[id] = kind;
    const resolved = applyDecisions(s.before, s.after, map, { registry, diff: state.diff, granularity: opts.granularity, defaultDecision: kind === "accept" ? "reject" : "accept" });
    const intoEditor = perspective === "base" ? kind === "accept" : kind === "reject";
    if (intoEditor) editor.update((tx) => reconcileDoc(tx, editor.getDoc(), resolved, registry));
    else state.other = resolved;
    compute();
  }

  const offChange = editor.on("change", () => compute());
  const offSelection = editor.on("selection", () => ui.onSelection());
  const api: EditorSuggestions = {
    get changes() {
      return state.diff.changes;
    },
    get diff() {
      return state.diff;
    },
    get remainingProposal() {
      return state.other ? (perspective === "base" ? state.other : editor.getDoc()) : null;
    },
    accept: (id) => decide("accept", [id]),
    reject: (id) => decide("reject", [id]),
    acceptAll: () => decide("accept", state.diff.changes.map((c) => c.id)),
    rejectAll: () => decide("reject", state.diff.changes.map((c) => c.id)),
    setProposed(doc) {
      state.other = doc;
      compute();
    },
    subscribe(l) {
      state.listeners.add(l);
      return () => state.listeners.delete(l);
    },
    destroy() {
      if (state.destroyed) return;
      state.destroyed = true;
      offChange();
      offSelection();
      ui.detach();
      editor.setDecorations(key, []);
      state.listeners.clear();
    },
  };
  compute();
  return api;
}
