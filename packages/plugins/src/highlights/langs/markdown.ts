import { isSpace } from "../runtime/char-class.js";
import type { LineLexer } from "../runtime/lexer.js";
import type { LineScanner } from "../runtime/scanner.js";

// Markdown. State: "" outside a fenced code block, otherwise the opening fence run (e.g. "```" or "~~~~").
// A fence line and every line inside a fence are one string token each.
// ponytail: a heading is one title token, so inline markup inside it is not styled.
// ponytail: inline code and link targets must close on the same line.
// ponytail: emphasis markers are styled by flanking position only, openers are not paired with closers.

const NO_FENCE = "";
const OPEN_FENCE = /^ {0,3}(`{3,}|~{3,})/;
const CLOSE_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const HEADING = /^ {0,3}#{1,6}(?:[ \t]+|$)/;
const QUOTE = /^ {0,3}>/;
// Matches the part after the link text's "]": "(" target, optional title, ")". The target is the first non-blank run.
const LINK_TAIL = /\(\s*([^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/y;
// ponytail: the target scan reads at most this many chars after "](", so a long run of unclosed "](" stays linear. Raise it if real URLs get cut.
const LINK_TARGET_MAX = 512;

function lineEnd(line: string): number {
  return line.endsWith("\r") ? line.length - 1 : line.length;
}

function emitRange(out: LineScanner, token: string, from: number, to: number): void {
  if (to > from) out.emit(token, from, to);
}

/** End index of the run of `ch` that starts at `start`. */
function runEnd(line: string, start: number, end: number, ch: string): number {
  let p = start;
  while (p < end && line.charAt(p) === ch) p++;
  return p;
}

/** Start of the next backtick run of exactly `n` backticks at or after `from`, or -1. */
function closingBackticks(line: string, from: number, end: number, n: number): number {
  let p = from;
  while (p < end) {
    if (line.charAt(p) !== "`") {
      p++;
      continue;
    }
    const stop = runEnd(line, p, end, "`");
    if (stop - p === n) return p;
    p = stop;
  }
  return -1;
}

/** Start of the last backtick run of each length, so a run without a partner is known without scanning for one. */
function lastBacktickRuns(line: string): Map<number, number> {
  const last = new Map<number, number>();
  for (const m of line.matchAll(/`+/g)) last.set(m[0].length, m.index);
  return last;
}

function isWord(c: string): boolean {
  return c !== "" && /[\p{L}\p{N}]/u.test(c);
}

function inlineCode(line: string, out: LineScanner, start: number, end: number, lastRuns: Map<number, number>): number {
  const n = runEnd(line, start, end, "`") - start;
  if ((lastRuns.get(n) ?? -1) <= start) return start + n;
  const close = closingBackticks(line, start + n, end, n);
  if (close < 0) return start + n;
  emitRange(out, "string", start, close + n);
  return close + n;
}

/** Emphasis markers: a run of "*" or "_" is one keyword token when it can open or close. */
function emphasisRun(line: string, out: LineScanner, start: number, end: number): number {
  const c = line.charAt(start);
  const stop = runEnd(line, start, end, c);
  const before = start > 0 ? line.charAt(start - 1) : "";
  const after = stop < end ? line.charAt(stop) : "";
  const canOpen = after !== "" && !isSpace(after);
  const canClose = before !== "" && !isSpace(before);
  const intraword = c === "_" && isWord(before) && isWord(after);
  if ((canOpen || canClose) && !intraword) emitRange(out, "keyword", start, stop);
  return stop;
}

/** Index of the first "]" at or after `from` and before `end`, or -1. */
function nextBracket(line: string, from: number, end: number): number {
  const i = line.indexOf("]", from);
  return i < 0 || i >= end ? -1 : i;
}

/** `close` is the index of the "]" that ends the link text (the first one after `start`), or -1. */
function inlineLink(line: string, out: LineScanner, start: number, end: number, close: number): number {
  if (close < 0 || line.charAt(close + 1) !== "(") return start + 1;
  const tail = line.slice(close + 1, Math.min(end, close + 1 + LINK_TARGET_MAX));
  LINK_TAIL.lastIndex = 0;
  const m = LINK_TAIL.exec(tail);
  if (!m) return start + 1;
  const target = m[1]!;
  const urlStart = close + 1 + m[0].indexOf(target, 1);
  emitRange(out, "string", urlStart, urlStart + target.length);
  return close + 1 + m[0].length;
}

function lexInline(line: string, out: LineScanner, from: number, end: number): void {
  let pos = from;
  // cached "]" search: -2 = not searched yet, -1 = no "]" left on the line. Positions only rise, so a found "]" stays valid until pos passes it.
  let close = -2;
  let lastRuns: Map<number, number> | undefined;
  while (pos < end) {
    const c = line.charAt(pos);
    if (c === "\\") pos += 2;
    else if (c === "`") pos = inlineCode(line, out, pos, end, (lastRuns ??= lastBacktickRuns(line)));
    else if (c === "*" || c === "_") pos = emphasisRun(line, out, pos, end);
    else if (c === "[") {
      if (close !== -1 && close < pos) close = nextBracket(line, pos, end);
      pos = inlineLink(line, out, pos, end, close);
    } else pos++;
  }
}

export const markdownLexer: LineLexer<string> = {
  initial: NO_FENCE,
  lexLine(line, state, out) {
    const end = lineEnd(line);
    const text = line.slice(0, end);
    if (state !== NO_FENCE) {
      emitRange(out, "string", 0, end);
      const close = CLOSE_FENCE.exec(text);
      const closes = close !== null && close[1]!.charAt(0) === state.charAt(0) && close[1]!.length >= state.length;
      return closes ? NO_FENCE : state;
    }
    const fence = OPEN_FENCE.exec(text);
    if (fence) {
      emitRange(out, "string", 0, end);
      return fence[1]!;
    }
    const heading = HEADING.exec(text);
    if (heading) {
      emitRange(out, "title", heading[0].length, end);
      return NO_FENCE;
    }
    let from = 0;
    const quote = QUOTE.exec(text);
    if (quote) {
      from = quote[0].length;
      emitRange(out, "comment", from - 1, from);
    }
    lexInline(line, out, from, end);
    return NO_FENCE;
  },
};
