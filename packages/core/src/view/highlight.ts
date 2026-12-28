// P2: code block syntax highlighting via the CSS Custom Highlight API
// (https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API).
// Headless and IME-safe by construction: this module never mutates the DOM
// tree (no wrapping spans, no attribute writes) -- it only *reads* a
// `codeBlock`'s already-rendered content div (built by inline-dom.ts/render.ts,
// owned by other tasks) and registers plain `Range` objects into the
// browser's own (per-Document, global) `CSS.highlights` registry. Composition
// never sees a DOM write from here, so there's nothing to cancel.
//
// `CSS.highlights` is feature-detected: current Chromium, WebKit (Safari)
// and Firefox all support it (verified across all three Playwright
// browsers); an older engine without it means every method below is a
// no-op, never a throw.
//
// A `Highlighter` maps a code string + language tag to token ranges. jul-editor
// only ever registers highlight names from the FIXED, documented
// `HIGHLIGHT_TOKENS` list below (as `jul-editor-<token>`) -- a highlighter
// implementation (e.g. @jul-editor/plugins' lowlight adapter) is responsible for
// mapping its own token vocabulary onto this list; anything else is dropped
// so a host page's `::highlight(jul-editor-...)` CSS never has to guess at an
// open-ended set of names.

import { getProp } from "../model/canonical.js";
import type { Registry } from "../model/schema.js";
import { plainTextOf } from "./inline-dom.js";
import { findContentEl } from "./dom.js";
import type { EditorState } from "../store/types.js";
import { clearAllForInstance, clearContribution, highlightApiSupported, setContribution } from "./highlight/registry.js";
import { collectTextNodes, mapRangeToDOM } from "./highlight/dom-ranges.js";

export { collectTextNodes, mapRangeToDOM } from "./highlight/dom-ranges.js";
export type { TextNodeSpan } from "./highlight/dom-ranges.js";

export const HIGHLIGHT_TOKENS = [
  "keyword",
  "string",
  "comment",
  "number",
  "title",
  "function",
  "attr",
  "built_in",
  "type",
  "literal",
  "meta",
  "variable",
  "punctuation",
] as const;
export type HighlightToken = (typeof HIGHLIGHT_TOKENS)[number];

const TOKEN_SET: ReadonlySet<string> = new Set(HIGHLIGHT_TOKENS);

/** A UTF-16 [from, to) offset range into the plain code string, tagged with
 * one of `HIGHLIGHT_TOKENS`. A `token` outside that fixed set is dropped. */
export interface HighlightRange {
  from: number;
  to: number;
  token: string;
}

export interface Highlighter {
  /** `key` is stable for one code block across re-highlights and differs
   * between code blocks, so a stateful highlighter can cache per block. */
  highlight(code: string, language: string, key?: string): HighlightRange[] | Promise<HighlightRange[]>;
  /** Called once per key the controller handed to `highlight`, when that
   * code block is removed or converted, on destroy, and when the highlighter
   * is replaced via setHighlighter. */
  release?(key: string): void;
}

const DEBOUNCE_MS = 50;

// --- Controller -------------------------------------------------------------

export interface HighlightController {
  /** Replaces (or, with `null`, clears) the active highlighter and
   * re-highlights every codeBlock currently in the doc. */
  setHighlighter(highlighter: Highlighter | null): void;
  /** Call after every commit with its `changedIds` (undefined for a full
   * reset e.g. setDoc) -- (re)schedules a debounced highlight pass for every
   * touched codeBlock, and clears highlighting for one that was removed. */
  onCommit(changedIds: ReadonlySet<string> | undefined): void;
  destroy(): void;
}

export interface CreateHighlightControllerOptions {
  root: HTMLElement;
  registry: Registry;
  getState: () => EditorState;
  /** True while `blockId` is under active IME composition -- a pass is
   * skipped entirely for that block until composition ends (the DOM's own
   * text node boundaries are in flux, and touching selection/DOM mid-
   * composition is never safe). */
  isComposing: (blockId: string) => boolean;
}

let nextInstanceId = 0;

export function createHighlightController(opts: CreateHighlightControllerOptions): HighlightController {
  const { root, registry, getState, isComposing } = opts;
  const instanceKey = `hl${++nextInstanceId}`;
  let highlighter: Highlighter | null = null;
  let destroyed = false;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const seq = new Map<string, number>(); // per-block: invalidates a stale (superseded or out-of-order) async result
  let seqCounter = 0; // global, so a seq value is never reused for the same block after clearBlock
  // Blocks whose keys were passed to the current highlighter.
  const handed = new Set<string>();

  function isCodeBlock(type: string): boolean {
    return registry.blocks.get(type)?.content === "code";
  }

  function codeBlockIds(): string[] {
    const ids: string[] = [];
    for (const [id, rec] of getState().store.records) if (isCodeBlock(rec.type)) ids.push(id);
    return ids;
  }

  function clearTimer(id: string): void {
    const t = timers.get(id);
    if (t !== undefined) {
      clearTimeout(t);
      timers.delete(id);
    }
  }

  function releaseBlock(id: string): void {
    if (!handed.delete(id)) return;
    try {
      highlighter?.release?.(`${instanceKey}:${id}`);
    } catch {
      // A plugin error during cleanup must not interrupt an editor commit or teardown.
    }
  }

  function clearBlock(id: string): void {
    clearTimer(id);
    seq.delete(id);
    clearContribution(root.ownerDocument, `${instanceKey}:${id}`);
    releaseBlock(id);
  }

  function reset(): void {
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    seq.clear();
    for (const id of handed) releaseBlock(id);
    clearAllForInstance(root.ownerDocument, instanceKey);
  }

  function schedule(id: string): void {
    if (destroyed || !highlighter || !highlightApiSupported()) return;
    clearTimer(id);
    const version = ++seqCounter;
    seq.set(id, version);
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        run(id, version);
      }, DEBOUNCE_MS),
    );
  }

  function run(id: string, version: number): void {
    if (destroyed || !highlighter) return;
    // a scheduled pass that lands mid-IME-composition can't touch the
    // DOM (the browser's own composition owns it) -- reschedule instead of
    // just dropping it, so the FIRST retry after compositionend actually
    // re-highlights the composed text (nothing else re-triggers a schedule
    // for this block: compositionend's own sync can be a genuine no-op
    // commit, e.g. when the DOM already matched, so its changedIds can end
    // up empty).
    if (isComposing(id)) {
      schedule(id);
      return;
    }
    const rec = getState().store.records.get(id);
    if (!rec || !isCodeBlock(rec.type)) return;
    const code = plainTextOf(rec.content ?? []);
    const language = (getProp({ id: rec.id, type: rec.type, props: rec.props }, "language", registry) as string | undefined) ?? "";
    const activeHighlighter = highlighter;
    const key = `${instanceKey}:${id}`;
    handed.add(id);
    // the executor turns a synchronous throw from highlight() into a rejection
    new Promise<HighlightRange[]>((resolve) => resolve(activeHighlighter.highlight(code, language, key)))
      .then((ranges) => {
        if (seq.get(id) !== version) return;
        if (isComposing(id)) {
          schedule(id);
          return;
        }
        applyRanges(id, ranges);
      })
      .catch(() => {
        if (seq.get(id) === version) clearContribution(root.ownerDocument, key);
      });
  }

  function applyRanges(id: string, ranges: HighlightRange[]): void {
    const key = `${instanceKey}:${id}`;
    const doc = root.ownerDocument;
    if (ranges.length === 0 || !highlightApiSupported()) {
      clearContribution(doc, key);
      return;
    }
    const contentEl = findContentEl(root, id);
    if (!contentEl) {
      clearContribution(doc, key);
      return;
    }
    const spans = collectTextNodes(contentEl);
    const byToken = new Map<string, Range[]>();
    for (const r of ranges) {
      if (!TOKEN_SET.has(r.token)) continue;
      const range = mapRangeToDOM(doc, spans, r.from, r.to);
      if (!range) continue;
      const list = byToken.get(r.token) ?? [];
      list.push(range);
      byToken.set(r.token, list);
    }
    setContribution(doc, key, byToken);
  }

  return {
    setHighlighter(next) {
      if (destroyed) return;
      reset();
      highlighter = next;
      if (next) for (const id of codeBlockIds()) schedule(id);
    },
    onCommit(changedIds) {
      if (!highlighter) return;
      if (!changedIds) {
        const live = new Set(codeBlockIds());
        for (const id of seq.keys()) if (!live.has(id)) clearBlock(id);
        for (const id of live) schedule(id);
        return;
      }
      const { store } = getState();
      for (const id of changedIds) {
        const rec = store.records.get(id);
        if (!rec) {
          clearBlock(id);
          continue;
        }
        // the reverse transition (a highlighted codeBlock's type just
        // flipped to something else) must clear its stale ranges too -- only
        // a MISSING record cleared before this, so a codeBlock->paragraph
        // conversion left its old Ranges registered forever.
        if (isCodeBlock(rec.type)) schedule(id);
        else clearBlock(id);
      }
    },
    destroy() {
      destroyed = true;
      reset();
      highlighter = null;
    },
  };
}
