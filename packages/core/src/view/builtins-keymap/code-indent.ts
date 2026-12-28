// Tab / Shift-Tab inside a codeBlock: indent or outdent the code lines, never the block.

import type { Keymap } from "../keymap.js";
import { plainText } from "./caret-edges.js";

/** One indent step inside a codeBlock (and a code-workspace editor, which
 * mirrors it): two spaces, the most common default for the languages the
 * picker offers. */
const CODE_INDENT = "  ";

/** Tab: a collapsed caret gets CODE_INDENT inserted at the caret; a range
 * within the block gets CODE_INDENT prepended to every line it touches.
 * Shift-Tab: every touched line loses one leading tab or up to
 * CODE_INDENT.length leading spaces. The selection is kept on the same text
 * (shifted by what was inserted/removed before each end). Always handled
 * for a text selection inside the block (even when there is nothing to
 * outdent), so the key never falls through to block-level indent; a range
 * that leaves the block is left to the default (multi-block) indent. */
export function indentCode(ctx: Parameters<Keymap[string]>[0], dir: 1 | -1): boolean {
  const sel = ctx.state.selection;
  if (!sel || sel.type !== "text") return false;
  if (sel.anchor.blockId !== sel.focus.blockId) return false;
  const blockId = sel.anchor.blockId;
  const rec = ctx.state.store.records.get(blockId);
  if (!rec) return false;
  const text = plainText(rec.content);
  const from = Math.min(sel.anchor.offset, sel.focus.offset);
  const to = Math.max(sel.anchor.offset, sel.focus.offset);
  if (dir === 1 && from === to) {
    const caret = { blockId, offset: from + CODE_INDENT.length };
    ctx.dispatch((tx) => tx.insertText({ blockId, offset: from }, CODE_INDENT).setSelection({ type: "text", anchor: caret, focus: caret }));
    return true;
  }
  // line starts touched by [from, to] (a range ending right at a line's
  // own start does not touch that line, the usual editor convention).
  const starts: number[] = [];
  let lineStart = text.lastIndexOf("\n", from - 1) + 1;
  const lastOffset = to > from && text[to - 1] === "\n" ? to - 1 : to;
  while (lineStart <= lastOffset) {
    starts.push(lineStart);
    const nl = text.indexOf("\n", lineStart);
    if (nl < 0 || nl >= lastOffset) break;
    lineStart = nl + 1;
  }
  // per line: [start, removeCount] for outdent, insert at start for indent.
  const edits = starts.map((start) => {
    if (dir === 1) return { start, remove: 0 };
    if (text[start] === "\t") return { start, remove: 1 };
    let n = 0;
    while (n < CODE_INDENT.length && text[start + n] === " ") n++;
    return { start, remove: n };
  });
  if (dir === -1 && edits.every((ed) => ed.remove === 0)) return true;
  const shift = (offset: number) => {
    let delta = 0;
    for (const ed of edits) {
      if (dir === 1) {
        if (ed.start <= offset) delta += CODE_INDENT.length;
      } else if (ed.start < offset) {
        delta -= Math.min(ed.remove, offset - ed.start);
      }
    }
    return offset + delta;
  };
  const anchor = { blockId, offset: shift(sel.anchor.offset) };
  const focus = { blockId, offset: shift(sel.focus.offset) };
  ctx.dispatch((tx) => {
    let t = tx;
    // back to front, so earlier offsets stay valid while later lines change.
    for (const ed of [...edits].reverse()) {
      t = dir === 1 ? t.insertText({ blockId, offset: ed.start }, CODE_INDENT) : ed.remove > 0 ? t.replaceContent(blockId, ed.start, ed.start + ed.remove, []) : t;
    }
    return t.setSelection({ type: "text", anchor, focus });
  });
  return true;
}
