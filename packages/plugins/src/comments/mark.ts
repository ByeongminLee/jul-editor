// The `comment` mark: how a thread is anchored to text.
//
// Why a mark (and not decorations over absolute positions):
//  - the core already keeps marks on text runs, so the anchor moves with the text
//    through typing, deletion, split/merge, indent, move, paste, undo/redo and
//    every op a collaboration plugin replays, with zero extra bookkeeping;
//  - marks stack: a run's `marks` array holds several `comment` marks with
//    different `threadId`s, so overlapping/nested threads just work (normalizeMarks
//    dedupes by canonical JSON, i.e. same threadId only);
//  - it serializes with the doc (JSON/HTML), so copy, export and snapshots keep anchors.
// Cost: the doc is "polluted" by thread ids, and an adapter that lost a thread leaves a
// dangling mark (rendered as plain text, see controller.ts's `orphanMarks`).
//
// Detaching: when ALL text carrying a thread's mark is deleted, the thread has no
// range left. The thread record is kept (status "detached" in ThreadView) and
// reattaches automatically if undo brings the text back.

import { defineMark, normalizeInline } from "@jul-editor/core";
import type { Block, Doc, Editor, EditorState, Inline, Mark, Op, Registry, Selection, Store, TextInline } from "@jul-editor/core";
import { orderPoints, contentLength, sliceContent, textSelectionBlockIds } from "@jul-editor/core";
import type { CommentAnchor, ThreadRange } from "./types.js";

export const COMMENT_MARK = "comment";

/** Register via `<Editor marks={[commentMark]}>` or `<EditorPlugin marks={[commentMark]}>`.
 *
 * Serde:
 *  - markdown: `omitFromMarkdown`, so the commented text is emitted plain (comments are
 *    not part of the markdown content; not reported as lossy to avoid noise on every export).
 *  - HTML: `<span data-thread-id="...">text</span>` out, and the same span read back on
 *    paste/fromHTML (parse() only accepts spans carrying data-thread-id).
 *  - live DOM: `<span data-mark="comment" data-mark-thread-id="...">` (core inline-dom). */
export const commentMark = defineMark({
  type: COMMENT_MARK,
  attrs: { threadId: "" },
  // typing right before/after a commented range must NOT grow the comment
  inclusive: false,
  omitFromMarkdown: true,
  html: {
    tag: "span",
    attrs: (m) => ({ "data-thread-id": String(m.attrs?.threadId ?? "") }),
    parse: (el) => {
      const id = el.getAttribute("data-thread-id");
      return id ? { type: COMMENT_MARK, attrs: { threadId: id } } : null;
    },
  },
});

export function threadIdOf(mark: Mark): string | null {
  return mark.type === COMMENT_MARK && typeof mark.attrs?.threadId === "string" && mark.attrs.threadId ? mark.attrs.threadId : null;
}

export type { ThreadRange };

const isTextInl = (inl: Inline): inl is TextInline => inl.type === "text";

/** Every comment-marked range in the doc, per thread id, in document order. Adjacent
 * runs of one block are merged into a single range. */
export function findCommentRanges(store: Store): Map<string, ThreadRange[]> {
  const out = new Map<string, ThreadRange[]>();
  const visit = (id: string): void => {
    const rec = store.records.get(id);
    if (!rec) return;
    let offset = 0;
    for (const inl of rec.content ?? []) {
      const len = isTextInl(inl) ? inl.text.length : 1;
      if (isTextInl(inl)) {
        for (const m of inl.marks ?? []) {
          const tid = threadIdOf(m);
          if (!tid) continue;
          const list = out.get(tid) ?? [];
          const last = list[list.length - 1];
          if (last && last.blockId === id && last.to === offset) last.to = offset + len;
          else list.push({ blockId: id, from: offset, to: offset + len });
          out.set(tid, list);
        }
      }
      offset += len;
    }
    for (const c of rec.childIds) visit(c);
  };
  for (const id of store.rootIds) visit(id);
  return out;
}

/** The thread ids whose mark covers the caret (innermost/most recently added last).
 * Uses the character before the caret, falling back to the one after, so a caret
 * sitting at either edge of a range still counts as "in" it. */
export function threadIdsAtPoint(state: EditorState): string[] {
  const sel = state.selection;
  if (!sel || sel.type !== "text") return [];
  const p = sel.focus;
  const content = state.store.records.get(p.blockId)?.content ?? [];
  const at = (index: number): string[] => {
    let seen = 0;
    for (const inl of content) {
      const len = isTextInl(inl) ? inl.text.length : 1;
      if (index >= seen && index < seen + len) return isTextInl(inl) ? (inl.marks ?? []).map(threadIdOf).filter((x): x is string => !!x) : [];
      seen += len;
    }
    return [];
  };
  const collapsed = sel.anchor.blockId === sel.focus.blockId && sel.anchor.offset === sel.focus.offset;
  // a non-collapsed selection counts only the chars it covers
  if (!collapsed) return at(Math.min(sel.anchor.offset, sel.focus.offset));
  const before = at(p.offset - 1);
  return before.length ? before : at(p.offset);
}

/** Blocks whose text can carry marks. Code and void blocks never do. Shared by the
 * client (selection ranges) and the server helpers, so both agree on what is markable. */
function isMarkableBlock(registry: Registry | undefined, rec: Block): boolean {
  const spec = registry?.blocks.get(rec.type);
  return spec ? spec.content === "inline" : rec.type !== "codeBlock" && !!rec.content;
}

function hasText(content: Inline[] | undefined, from: number, to: number): boolean {
  return from >= 0 && from < to && sliceContent(content ?? [], from, to).some(isTextInl);
}

/** Per-block [from,to) pieces of a text selection, in document order. */
export function rangesOfSelection(store: Store, registry: Registry | undefined, sel: Extract<Selection, { type: "text" }>): ThreadRange[] {
  const ids = textSelectionBlockIds(store, sel);
  const [start, end] = orderPoints(store, sel.anchor, sel.focus);
  const out: ThreadRange[] = [];
  for (const blockId of ids) {
    const rec = store.records.get(blockId);
    if (!rec || !isMarkableBlock(registry, rec)) continue;
    const len = contentLength(rec.content);
    const from = blockId === start.blockId ? start.offset : 0;
    const to = blockId === end.blockId ? Math.min(end.offset, len) : len;
    if (hasText(rec.content, from, to)) out.push({ blockId, from, to });
  }
  return out;
}

/** The plain text of some ranges (text runs only, blocks joined by a space). This one
 * function builds every quote, client and server, so a quote always matches its ranges. */
export function quoteOfRanges(store: Store, ranges: ThreadRange[]): string {
  return ranges
    .map((r) =>
      sliceContent(store.records.get(r.blockId)?.content ?? [], r.from, r.to)
        .map((i) => (isTextInl(i) ? i.text : ""))
        .join(""),
    )
    .join(" ");
}

/** The plain text a text selection covers (blocks joined by a space). "" for no real range. */
export function quoteOfSelection(store: Store, registry: Registry | undefined, sel: Extract<Selection, { type: "text" }>): string {
  return quoteOfRanges(store, rangesOfSelection(store, registry, sel));
}

/** Builds a text anchor from the markable parts of a selection. */
export function commentAnchorOfSelection(store: Store, registry: Registry, selection: Selection | null): CommentAnchor | null {
  if (selection?.type !== "text") return null;
  const ranges = rangesOfSelection(store, registry, selection);
  const quote = quoteOfRanges(store, ranges);
  return quote ? { type: "text", quote, ranges } : null;
}

/** A comment mark operation usable by both core and collaboration. */
export type SetMarkOp = Extract<Op, { type: "setMark" }>;

const setMarkOp = (r: ThreadRange, threadId: string, add: boolean): SetMarkOp => ({
  type: "setMark",
  id: r.blockId,
  from: r.from,
  to: r.to,
  mark: { type: COMMENT_MARK, attrs: { threadId } },
  add,
});

/** Adds `{comment, threadId}` to every text run inside `sel`. Returns false when the
 * selection holds no markable text. One undo step. Uses setMark (not replaceContent), so
 * text typed by a collaborator in the same range is kept and merged, not overwritten. */
export function addCommentMark(editor: Editor, registry: Registry | undefined, sel: Extract<Selection, { type: "text" }>, threadId: string): boolean {
  const ranges = rangesOfSelection(editor.getState().store, registry, sel);
  if (ranges.length === 0) return false;
  editor.update((tx) => {
    for (const r of ranges) tx.setMark(r.blockId, r.from, r.to, { type: COMMENT_MARK, attrs: { threadId } }, true);
    return tx;
  });
  return true;
}

/** Strips `threadId`'s mark everywhere (thread deleted). No-op (no history entry) when none exist. */
export function removeCommentMark(editor: Editor, threadId: string): boolean {
  const ranges = findCommentRanges(editor.getState().store).get(threadId);
  if (!ranges || ranges.length === 0) return false;
  editor.update((tx) => {
    for (const r of ranges) tx.setMark(r.blockId, r.from, r.to, { type: COMMENT_MARK, attrs: { threadId } }, false);
    return tx;
  });
  return true;
}

// ---- server side -------------------------------------------------------------------------

/** More pieces than this in one anchor is treated as hostile input. */
export const MAX_ANCHOR_RANGES = 50;

/** Checks client-sent ranges against the host's copy. Any bad piece fails the whole list. */
function checkRanges(store: Store, registry: Registry, input: unknown[]): ThreadRange[] | null {
  const out: ThreadRange[] = [];
  for (const r of input) {
    if (!r || typeof r !== "object") return null;
    const { blockId, from, to } = r as Record<string, unknown>;
    if (typeof blockId !== "string" || typeof from !== "number" || typeof to !== "number") return null;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || from >= to) return null;
    const rec = store.records.get(blockId);
    if (!rec || !isMarkableBlock(registry, rec)) return null;
    // past the end is not hostile by itself: the block may have become shorter since the selection
    out.push({ blockId, from, to: Math.min(to, contentLength(rec.content)) });
  }
  return out;
}

/** The single place in `blockId` where `quote` occurs, as a range; null when it occurs
 * zero or several times. Matches the text only, with offsets mapped back to the content. */
function uniqueSpan(store: Store, blockId: string, quote: string): ThreadRange | null {
  let plain = "";
  const at: number[] = [];
  let offset = 0;
  for (const inl of store.records.get(blockId)?.content ?? []) {
    if (isTextInl(inl)) for (let i = 0; i < inl.text.length; i++) {
      plain += inl.text[i];
      at.push(offset + i);
    }
    offset += isTextInl(inl) ? inl.text.length : 1;
  }
  const first = plain.indexOf(quote);
  if (first === -1 || plain.indexOf(quote, first + 1) !== -1) return null;
  return { blockId, from: at[first]!, to: at[first + quote.length - 1]! + 1 };
}

/** Ops that put a thread's comment mark on a text anchor, for the host to apply to its own
 * copy of the document (server mode). `anchor` is untrusted: anything the client sent.
 *
 * Rule: if the text at `ranges` still equals `quote`, mark those ranges. Otherwise, for a
 * single-block anchor only, mark the one place where `quote` occurs in that block (the text
 * was moved). Anything else, or any invalid input, gives null, and the thread stays a
 * quote-only thread. Never throws. */
export function commentMarkOps(store: Store, registry: Registry, anchor: unknown, threadId: string, maxRanges = MAX_ANCHOR_RANGES): SetMarkOp[] | null {
  if (typeof threadId !== "string" || !threadId || !registry.isKnownMark(COMMENT_MARK)) return null;
  if (!anchor || typeof anchor !== "object") return null;
  const { type, quote, ranges } = anchor as Record<string, unknown>;
  if (type !== "text" || typeof quote !== "string" || !quote) return null;
  if (!Array.isArray(ranges) || ranges.length === 0 || ranges.length > maxRanges) return null;
  const checked = checkRanges(store, registry, ranges);
  if (!checked) return null;
  // older anchors may include a range that holds only mentions, which takes no mark
  const marked = checked.filter((r) => hasText(store.records.get(r.blockId)?.content, r.from, r.to));
  if (marked.length && checked.every((r) => r.from < r.to) && quoteOfRanges(store, checked) === quote) return marked.map((r) => setMarkOp(r, threadId, true));
  if (checked.length !== 1) return null;
  const place = uniqueSpan(store, checked[0]!.blockId, quote);
  return place ? [setMarkOp(place, threadId, true)] : null;
}

/** Ops that strip `threadId`'s mark from the host's copy (the thread was deleted). */
export function removeCommentMarkOps(store: Store, threadId: string): SetMarkOp[] {
  return (findCommentRanges(store).get(threadId) ?? []).map((r) => setMarkOp(r, threadId, false));
}

/** Removes all comment marks and merges adjacent text with matching marks. */
export function withoutComments(doc: Doc, registry: Registry): Doc {
  function strip(block: Block): Block {
    const copy = { ...block };
    if (block.children) copy.children = block.children.map(strip);
    if (block.content?.some((i) => isTextInl(i) && i.marks?.some((m) => m.type === COMMENT_MARK))) {
      copy.content = normalizeInline(block.content.map((i) =>
        isTextInl(i) ? { ...i, marks: i.marks?.filter((m) => m.type !== COMMENT_MARK) } : i
      ), registry);
    }
    return copy;
  }
  return { ...doc, blocks: doc.blocks.map(strip) };
}

/** Convenience: a block (by id) still present in the doc? */
export function hasBlock(store: Store, id: string): boolean {
  return store.records.has(id);
}

/** Block id -> pre-order index, for sorting threads by document position. */
export function docOrder(store: Store): Map<string, number> {
  const out = new Map<string, number>();
  const visit = (id: string): void => {
    out.set(id, out.size);
    for (const c of store.records.get(id)?.childIds ?? []) visit(c);
  };
  for (const id of store.rootIds) visit(id);
  return out;
}
