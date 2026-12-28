import { newId } from "../../model/id.js";
import type { Registry } from "../../model/schema.js";
import type { Block, Doc } from "../../model/types.js";
import { decodeClipboard } from "../../clipboard";
import { normalizeDoc } from "../../model/canonical.js";
import { sanitizeUrl } from "../../model/url.js";
import type { Selection } from "../../store/types.js";
import type { ClipboardDeps, InsertFragmentFn } from "./types.js";
import type { ClipboardState } from "./state.js";
import { isInsideVoidEvent } from "../dom.js";
import { tryEmbedPaste } from "../embed-paste.js";
import { trimAutolinkTrailing } from "../input-rules.js";
import { insertLinkedText, replaceMarks } from "../marks.js";
import { promoteSelection, readDOMSelection } from "../selection.js";

// Paste handling for the clipboard (see clipboard.ts): bare-URL autolink, Shift+paste, embed/markdown/html decode. Factory over the attachClipboard closure.
export interface PasteCtx extends Pick<ClipboardDeps, "root" | "registry" | "getState" | "runDispatch" | "marksRef" | "pasteUrlInterceptors"> {
  state: ClipboardState;
  insertFragmentAndUploads: InsertFragmentFn;
}

/** Plain lines as a table (tabs separate cells), so a plain paste fills the selected cells instead of clearing them. */
function asTable(doc: Doc, registry: Registry): Doc {
  const rows = doc.blocks.map((line): Block => ({
    id: newId(),
    type: "tableRow",
    props: {},
    children: (line.content ?? []).map((i) => ("text" in i ? String(i.text) : "")).join("").split("\t").map((text) => ({
      id: newId(),
      type: "tableCell",
      props: {},
      content: text ? [{ type: "text", text }] : [],
    })),
  }));
  return normalizeDoc({ ...doc, blocks: [{ id: newId(), type: "table", props: {}, children: rows }] }, registry);
}

export function createPasteHandlers(ctx: PasteCtx) {
  const { state, root, registry, getState, runDispatch, marksRef, insertFragmentAndUploads } = ctx;

  // pasting a bare URL (nothing else in the clipboard's plain text --
  // no whitespace at all once trimmed) autolinks it instead of running the
  // ordinary markdown/HTML decode path: a collapsed caret gets the URL
  // inserted as linked text; a real (non-collapsed, same-block) selection
  // gets its own text wrapped in the link mark instead (its text is kept,
  // not replaced by the URL).
  const BARE_URL_RE = /^(?:https?:\/\/|www\.)\S+$/i;

  function tryAutolinkPaste(e: ClipboardEvent, sel: Selection): boolean {
    const raw = e.clipboardData?.getData("text/plain")?.trim() ?? "";
    if (!BARE_URL_RE.test(raw)) return false;
    // same trailing-punctuation trim as inputRules.ts's autolink-on-type
    // rule (a pasted "https://example.com." must not link the period).
    const text = trimAutolinkTrailing(raw);
    if (!text) return false;
    const href = sanitizeUrl(/^www\./i.test(text) ? `https://${text}` : text, "link");
    if (href === null) return false;
    if (sel.type === "text" && sel.anchor.blockId === sel.focus.blockId && sel.anchor.offset === sel.focus.offset) {
      insertLinkedText(runDispatch, marksRef, sel.anchor, href, text);
      return true;
    }
    if (sel.type === "text" && sel.anchor.blockId === sel.focus.blockId) {
      const blockId = sel.anchor.blockId;
      const from = Math.min(sel.anchor.offset, sel.focus.offset);
      const to = Math.max(sel.anchor.offset, sel.focus.offset);
      runDispatch((tx) => replaceMarks(tx, getState().store, { blockId, from, to }, ["link"], { type: "link", attrs: { href } }));
      return true;
    }
    return false;
  }


  // Cmd/Ctrl+Shift+V = "paste as plain text" (Notion): the `paste` event
  // itself carries no modifier state, so remember it from the keydown that
  // precedes it. Cleared by the paste itself, by keyup of V/Shift, and on blur
  // (a menu-driven paste never sets it, so it can't go stale-true).
  function onKeyDownForPaste(e: KeyboardEvent): void {
    state.shiftPaste = e.shiftKey && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "v";
  }
  function clearShiftPaste(): void {
    state.shiftPaste = false;
  }

  /** The selection a paste lands on. Block/cells selections have no DOM
   * correlate and stay model-owned; a text (or missing) model selection is
   * reconciled against the live DOM selection first, same as keydown's
   * syncedSelection: a click can place the caret before the async
   * selectionchange reaches the model -- e.g. right after a value
   * replacement (setDoc/Restore) cleared the model selection, clicking the
   * same empty block the caret was in before fires no selectionchange the
   * editor acts on, and the first paste was then ignored outright (left to
   * the browser's unmanaged native paste). */
  function pasteSelection(): Selection | null {
    const modelSel = getState().selection;
    if (modelSel && modelSel.type !== "text") return modelSel;
    const raw = readDOMSelection(root);
    if (!raw) return modelSel;
    return promoteSelection(getState().store, registry, raw);
  }


  function onPaste(e: ClipboardEvent): void {
    if (isInsideVoidEvent(e)) return;
    const sel = pasteSelection();
    if (!sel) return;
    e.preventDefault();
    const plain = state.shiftPaste;
    state.shiftPaste = false;
    // shift-paste skips embed/autolink/markdown/html conversion alike.
    if (!plain && tryEmbedPaste(e.clipboardData?.getData("text/plain") ?? "", sel, getState, runDispatch, ctx.pasteUrlInterceptors)) return;
    if (!plain && tryAutolinkPaste(e, sel)) return;
    const { doc, pendingUploads, files } = decodeClipboard(e.clipboardData ?? { getData: () => "" }, { registry, plain });
    insertFragmentAndUploads({ at: sel }, plain && sel.type === "cells" ? asTable(doc, registry) : doc, pendingUploads, files);
  }

  return { onKeyDownForPaste, clearShiftPaste, onPaste };
}
