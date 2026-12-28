import { isSpace } from "../runtime/char-class.js";
import type { LineLexer } from "../runtime/lexer.js";
import type { LineScanner } from "../runtime/scanner.js";

// YAML. State: NORMAL (-1), or the indentation of the key whose value is a block scalar ("|" or ">").
// While the state is open, a line indented deeper than that key is the scalar body: one string token.
// Below NORMAL the state is NORMAL minus the number of flow collections ("[" or "{") left open.
// ponytail: quoted scalars must close on the same line; a multi-line quoted value reads as plain text after its first line.
// ponytail: plain values are string unless they read as a literal (true, false, null, ~) or a number.

const NORMAL = -1;
const LITERAL = /^(?:true|True|TRUE|false|False|FALSE|null|Null|NULL|~)$/;
const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$|^0x[\da-fA-F]+$|^0o[0-7]+$/;
const BLOCK_HEADER = /[|>][1-9+-]*/y;

function lineEnd(line: string): number {
  return line.endsWith("\r") ? line.length - 1 : line.length;
}

function emitRange(out: LineScanner, token: string, from: number, to: number): void {
  if (to > from) out.emit(token, from, to);
}

function leadingSpaces(line: string, end: number): number {
  let p = 0;
  while (p < end && line.charAt(p) === " ") p++;
  return p;
}

/** The first non-blank character at or after `from`, or "" at line end. */
function nextNonSpace(line: string, from: number, end: number): string {
  let p = from;
  while (p < end && isSpace(line.charAt(p))) p++;
  return p < end ? line.charAt(p) : "";
}

/** End of a plain scalar starting at `from`: stops before ": ", before " #", or at line end, without trailing blanks.
 * Inside a flow collection it also stops before a comma or bracket. */
function plainEnd(line: string, from: number, end: number, inFlow: boolean): number {
  let p = from;
  while (p < end) {
    const c = line.charAt(p);
    if (c === ":" && (p + 1 >= end || isSpace(line.charAt(p + 1)))) break;
    if (inFlow && ",[]{}".includes(c)) break;
    if (c === "#" && p > from && isSpace(line.charAt(p - 1))) break;
    p++;
  }
  let e = p;
  while (e > from && isSpace(line.charAt(e - 1))) e--;
  return e;
}

/** End of an alias or anchor name (sigil included) starting at `from`. */
function anchorEnd(line: string, from: number, end: number): number {
  let p = from + 1;
  while (p < end && !isSpace(line.charAt(p)) && !",[]{}".includes(line.charAt(p))) p++;
  return p;
}

/** Index just past the closing quote of the scalar opened at `start`, or -1 when it does not close before `end`. */
function quotedEnd(line: string, start: number, end: number): number {
  const q = line.charAt(start);
  let p = start + 1;
  while (p < end) {
    const c = line.charAt(p);
    if (q === '"' && c === "\\") {
      p += 2;
    } else if (c === q) {
      if (q === "'" && line.charAt(p + 1) === "'") p += 2;
      else return p + 1;
    } else {
      p++;
    }
  }
  return -1;
}

/** End index of a block scalar header ("|", ">", with optional indicators) at `start`, or -1 when none starts there. */
function headerEnd(line: string, start: number, end: number): number {
  BLOCK_HEADER.lastIndex = start;
  const m = BLOCK_HEADER.exec(line);
  if (!m) return -1;
  const after = start + m[0].length;
  return after === end || isSpace(line.charAt(after)) ? after : -1;
}

export const yamlLexer: LineLexer<number> = {
  initial: NORMAL,
  lexLine(line, state, out) {
    const end = lineEnd(line);
    const indent = leadingSpaces(line, end);
    if (state > NORMAL) {
      if (indent === end) return state;
      if (indent > state) {
        out.pos = end;
        emitRange(out, "string", indent, end);
        return state;
      }
    }
    const text = line.slice(0, end);
    if (text === "---" || text === "...") {
      emitRange(out, "meta", 0, end);
      return NORMAL;
    }

    let block = NORMAL;
    let depth = Math.max(0, NORMAL - state);
    while (out.pos < end) {
      const start = out.pos;
      const c = line.charAt(start);
      const prev = start > 0 ? line.charAt(start - 1) : "";
      const afterSpace = start === 0 || isSpace(prev);
      const blankAfter = start + 1 >= end || isSpace(line.charAt(start + 1));
      if (isSpace(c)) {
        out.pos++;
      } else if (c === "#" && afterSpace) {
        out.pos = end;
        emitRange(out, "comment", start, end);
      } else if (c === "-" && blankAfter) {
        // Sequence entry marker.
        out.pos++;
      } else if (c === ":" && blankAfter) {
        // Key separator.
        out.pos++;
      } else if ("?,[]{}".includes(c)) {
        out.pos++;
        if (c === "[" || c === "{") depth++;
        else if (c === "]" || c === "}") depth = Math.max(0, depth - 1);
      } else if ((c === "&" || c === "*") && (afterSpace || "[{,".includes(prev)) && anchorEnd(line, start, end) > start + 1) {
        out.pos = anchorEnd(line, start, end);
        emitRange(out, "variable", start, out.pos);
      } else if ((c === "|" || c === ">") && afterSpace && headerEnd(line, start, end) > 0) {
        out.pos = headerEnd(line, start, end);
        emitRange(out, "punctuation", start, out.pos);
        block = indent;
      } else if (c === '"' || c === "'") {
        const close = quotedEnd(line, start, end);
        out.pos = close < 0 ? end : close;
        const token = nextNonSpace(line, out.pos, end) === ":" ? "attr" : "string";
        emitRange(out, token, start, out.pos);
      } else {
        const e = plainEnd(line, start, end, depth > 0);
        const value = line.slice(start, e);
        out.pos = e;
        let token = "string";
        if (nextNonSpace(line, e, end) === ":") token = "attr";
        else if (LITERAL.test(value)) token = "literal";
        else if (NUMBER.test(value)) token = "number";
        emitRange(out, token, start, e);
      }
    }
    return block > NORMAL ? block : NORMAL - depth;
  },
};
