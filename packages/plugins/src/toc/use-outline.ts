"use client";

// Live outline hook: re-reads the heading list on every editor commit but hands React the SAME array
// while nothing heading-related changed, so typing in a paragraph never re-renders the TOC.
import { createContext, useContext, useRef, useSyncExternalStore } from "react";
import { getMentionDisplayTexts, mentionShownText, onMentionDisplayChange } from "@jul-editor/core";
import type { Doc, Editor, MentionInline } from "@jul-editor/core";
import { DATE_KIND, STATUS_KIND } from "../confluence/chips.js";
import { extractOutline, extractOutlineFromDoc, outlineEqual } from "./outline.js";
import type { OutlineEntry, OutlineOptions } from "./outline.js";

/** Read-only pages (EditorView renderers get no doc) provide the document here. */
export const TocDocContext = /* @__PURE__ */ createContext<Doc | null>(null);
export const TocDocProvider = TocDocContext.Provider;

const EMPTY: OutlineEntry[] = [];
const shownText = ({ attrs }: MentionInline) => mentionShownText(attrs.kind, attrs.id, attrs.label);
const serverText = ({ attrs }: MentionInline) =>
  attrs.kind === STATUS_KIND || attrs.kind === DATE_KIND ? attrs.label : getMentionDisplayTexts().pending;

export function useOutline(editor: Editor | null | undefined, opts: OutlineOptions = {}, doc?: Doc | null): OutlineEntry[] {
  const ctxDoc = useContext(TocDocContext);
  const cache = useRef<OutlineEntry[]>(EMPTY);
  const snapshot = (mentionText: OutlineOptions["mentionText"]): OutlineEntry[] => {
    const options = { ...opts, mentionText };
    const source = doc ?? ctxDoc;
    const next = editor ? extractOutline(editor.getState().store, options) : source ? extractOutlineFromDoc(source, options) : EMPTY;
    if (!outlineEqual(cache.current, next)) cache.current = next;
    return cache.current;
  };
  const subscribe = (listener: () => void) => {
    const offEditor = editor?.on("change", listener);
    const offMentions = onMentionDisplayChange(listener);
    return () => {
      offEditor?.();
      offMentions();
    };
  };
  // Browser resolvers are unavailable during server rendering; status and date chips never need one.
  return useSyncExternalStore(subscribe, () => snapshot(opts.mentionText ?? shownText),
    () => snapshot(opts.mentionText ?? serverText));
}
