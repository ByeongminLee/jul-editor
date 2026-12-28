// Copy and cut of the current selection (clipboard write). Paste/drop live in view/clipboard.ts.
// Moved verbatim out of attachInteraction (view/interaction.ts); the reuse of the delete helpers and
// preOrderStart goes through the ctx instead of closure variables.

import { encodeClipboard } from "../../clipboard/index.js";
import type { Registry } from "../../model/schema.js";
import type { Doc } from "../../model/types.js";
import { extractFragment } from "../../store/store.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import type { EditorState, Point, Selection } from "../../store/types.js";
import { isInsideVoidEvent } from "../dom.js";

export interface ClipboardCtx {
  registry: Registry;
  getState: () => EditorState;
  runDispatch: (build: (tx: Transaction) => Transaction) => TransactionResult;
  preOrderStart: (a: Point, b: Point) => Point;
  /** Live-DOM reconciled selection (attachInteraction's syncedSelection). */
  syncedSelection: () => Selection | null;
}

export function createClipboardHandlers(ctx: ClipboardCtx) {
  const { registry, getState, runDispatch, preOrderStart, syncedSelection } = ctx;

  function writeClipboardData(dt: DataTransfer | null, fragment: Doc): void {
    if (!dt || fragment.blocks.length === 0) return;
    const encoded = encodeClipboard(fragment, { registry });
    dt.setData("text/plain", encoded["text/plain"]);
    dt.setData("text/html", encoded["text/html"]);
    dt.setData("application/x-jul-editor+json", encoded["application/x-jul-editor+json"]);
  }

  function onCopy(e: ClipboardEvent): void {
    if (isInsideVoidEvent(e)) return;
    const sel = syncedSelection(); // same live-DOM reconcile as keydown/paste (a click's selectionchange may not have landed yet)
    if (!sel) return;
    const fragment = extractFragment(getState().store, sel, registry);
    if (fragment.blocks.length === 0) return;
    e.preventDefault();
    writeClipboardData(e.clipboardData, fragment);
  }

  function onCut(e: ClipboardEvent): void {
    if (isInsideVoidEvent(e)) return;
    const sel = syncedSelection(); // same live-DOM reconcile as keydown/paste (a click's selectionchange may not have landed yet)
    if (!sel) return;
    const fragment = extractFragment(getState().store, sel, registry);
    if (fragment.blocks.length === 0) return;
    e.preventDefault();
    writeClipboardData(e.clipboardData, fragment);
    // One history entry: every branch below is a single dispatch.
    if (sel.type === "cells") {
      runDispatch((tx) => tx.deleteRange(sel));
      return;
    }
    if (sel.type === "block") {
      runDispatch((tx) => tx.deleteRange(sel));
      return;
    }
    const start = preOrderStart(sel.anchor, sel.focus);
    runDispatch((tx) => tx.deleteRange(sel).setSelection({ type: "text", anchor: start, focus: start }));
  }

  return { onCopy, onCut };
}
