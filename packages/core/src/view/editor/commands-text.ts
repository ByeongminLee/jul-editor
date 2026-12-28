// Text-level editor commands: undo/redo, stored marks, block type and block insert, indent/outdent.

import { normalizeMarks } from "../../model/canonical.js";
import type { Mark } from "../../model/types.js";
import { normalizeLinkHref, sanitizeUrl } from "../../model/url.js";
import { blockTypeTargets, cellSelectionIds, markRanges } from "../../store/edits.js";
import { structuralMove } from "../structural-move.js";
import { canApplyMarks, insertLinkedText, insertMarksAt, linkAt, replaceMarks, textSelectionBlockIds, toggleMarkOrStore } from "../marks.js";
import { currentBlockIds, currentCaret, insertPosition } from "./selection-queries.js";
import type { Editor, EditorCommandCtx } from "./types.js";

export function createTextCommands(ctx: EditorCommandCtx): Pick<Editor["commands"], "undo" | "redo" | "toggleMark" | "setMark" | "unsetMark" | "setTextAlign" | "setLink" | "setBlockType" | "insertBlock" | "indent" | "outdent"> {
  const { element, registry, rt, history, getView, extensions, marksRef, commitAndSync } = ctx;

  function changeMarks(types: readonly string[], input?: Mark): void {
    const mark = input && normalizeMarks([input], registry)?.[0];
    if (rt.readOnly || !types.length || (input && (!mark || !registry.isKnownMark(mark.type)))) return;
    getView().flushPendingComposition();
    const state = getView().getState();
    const { selection: sel, store } = state;
    if (!sel) return;
    const ranges = markRanges(store, sel, registry);
    if (!ranges.length) return;
    const caret = currentCaret(state);
    if (caret) {
      const next = insertMarksAt(state, marksRef, caret, registry).filter((m) => !types.includes(m.type));
      if (mark) next.push(mark);
      marksRef.stored = next;
      return;
    }
    commitAndSync((tx) => {
      for (const range of ranges) replaceMarks(tx, store, range, types, mark);
      return tx;
    });
  }

  return {
    undo() {
      if (rt.readOnly) return;
      const entry = history.undo(rt.state.store);
      if (!entry) return;
      rt.state = entry.state;
      getView().setState(entry.state, entry.changedIds);
      // undo can remove (or change) the very trigger text an open slash/
      // mention suggestion is tracking -- re-evaluate it against the restored
      // state instead of leaving it open with a now-stale range.
      extensions.suggestions.notifyTextChange();
    },
    redo() {
      if (rt.readOnly) return;
      const entry = history.redo(rt.state.store);
      if (!entry) return;
      rt.state = entry.state;
      getView().setState(entry.state, entry.changedIds);
      extensions.suggestions.notifyTextChange();
    },
    toggleMark(markType, attrs) {
      // Collapsed selection: no range to flip yet -- records a stored mark
      // instead, applied to the next actually-typed text.
      toggleMarkOrStore(getView().getState(), marksRef, commitAndSync, markType, attrs, registry);
    },
    setMark(mark) {
      changeMarks([mark.type], mark);
    },
    unsetMark(types) {
      changeMarks(typeof types === "string" ? [types] : types);
    },
    setTextAlign(align) {
      if (rt.readOnly) return;
      getView().flushPendingComposition();
      const { selection: sel, store } = getView().getState();
      if (!sel) return;
      const ids = sel.type === "cells" ? cellSelectionIds(store, registry, sel)
        : blockTypeTargets(store, registry, sel.type === "text" ? textSelectionBlockIds(store, sel) : sel.ids);
      const textAlign = align === "left" ? undefined : align;
      commitAndSync((tx) => {
        for (const id of ids) if (store.records.get(id)?.props.textAlign !== textAlign) tx.setProps(id, { textAlign });
        return tx;
      });
    },
    setLink(href, text) {
      if (rt.readOnly) return;
      const safe = sanitizeUrl(normalizeLinkHref(href), "link");
      if (!safe) return;
      getView().flushPendingComposition();
      const mark = { type: "link", attrs: { href: safe } };
      const at = currentCaret(getView().getState());
      if (!at) return changeMarks([mark.type], mark);
      if (!canApplyMarks(rt.state, registry)) return;
      const { store } = rt.state;
      const span = linkAt(store.records.get(at.blockId)?.content ?? [], at.offset);
      if (span) commitAndSync((tx) => replaceMarks(tx, store, { blockId: at.blockId, ...span }, ["link"], mark));
      else insertLinkedText(commitAndSync, marksRef, at, safe, text ?? href);
    },
    setBlockType(blockType, props) {
      const state = getView().getState();
      const sel = state.selection;
      const ids = blockTypeTargets(state.store, registry, sel?.type === "text" ? textSelectionBlockIds(state.store, sel) : currentBlockIds(state));
      if (ids.length === 0) return;
      commitAndSync((tx) => tx.setBlockType(ids, blockType, props));
    },
    insertBlock(block) {
      const { parentId, index } = insertPosition(getView().getState());
      commitAndSync((tx) => tx.insertBlock(parentId, index, block));
    },
    indent() {
      const move = structuralMove(getView().getState(), registry, "indent", undefined, element);
      if (move) commitAndSync(move);
    },
    outdent() {
      const move = structuralMove(getView().getState(), registry, "outdent", undefined, element);
      if (move) commitAndSync(move);
    },
  };
}
