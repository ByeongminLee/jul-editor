import { isSpace } from "../runtime/char-class.js";
import type { LineLexer } from "../runtime/lexer.js";
import type { LineScanner } from "../runtime/scanner.js";

// HTML. State: the mode left open at line end.
//   TEXT text, COMMENT inside <!-- -->, TAG inside a start or end tag, DECLARATION inside <! ... >,
//   DOUBLE and SINGLE inside a quoted attribute value, AFTER_EQUALS just after "=" inside a tag.
// ponytail: <script> and <style> bodies are lexed as HTML text, not as JavaScript or CSS.
// ponytail: unquoted attribute values end at whitespace or ">" and form one string token.

const TEXT = 0;
const COMMENT = 1;
const TAG = 2;
const DECLARATION = 3;
const DOUBLE = 4;
const SINGLE = 5;
const AFTER_EQUALS = 6;

const ENTITY = /&(?:#\d+|#[xX][\da-fA-F]+|[A-Za-z][A-Za-z\d]*);/y;

function lineEnd(line: string): number {
  return line.endsWith("\r") ? line.length - 1 : line.length;
}

function emitRange(out: LineScanner, token: string, from: number, to: number): void {
  if (to > from) out.emit(token, from, to);
}

function isAlpha(c: string): boolean {
  return /^[A-Za-z]$/.test(c);
}

/** True for characters that can appear in a tag or attribute name. */
function isNameChar(c: string): boolean {
  return c !== "" && !isSpace(c) && !`<>/="'`.includes(c);
}

function scanName(line: string, from: number, end: number): number {
  let p = from;
  while (p < end && isNameChar(line.charAt(p))) p++;
  return p;
}

/** Lexes from `tokenStart` up to and including `delim` (searched from `searchFrom`), or to line end. Returns true when `delim` closed. */
function lexSpan(
  line: string,
  out: LineScanner,
  end: number,
  tokenStart: number,
  searchFrom: number,
  delim: string,
  token: string,
): boolean {
  const close = line.indexOf(delim, searchFrom);
  const closed = close >= 0 && close + delim.length <= end;
  out.pos = closed ? close + delim.length : end;
  emitRange(out, token, tokenStart, out.pos);
  return closed;
}

/** Text between tags: entities are literal, everything else is unstyled. */
function lexText(line: string, out: LineScanner, end: number): number {
  const start = out.pos;
  const c = line.charAt(start);
  if (c === "&") {
    ENTITY.lastIndex = start;
    const m = ENTITY.exec(line);
    out.pos = m ? start + m[0].length : start + 1;
    if (m) emitRange(out, "literal", start, out.pos);
    return TEXT;
  }
  if (c !== "<") {
    let p = start + 1;
    while (p < end && line.charAt(p) !== "<" && line.charAt(p) !== "&") p++;
    out.pos = p;
    return TEXT;
  }
  if (line.startsWith("<!--", start)) return lexSpan(line, out, end, start, start + 4, "-->", "comment") ? TEXT : COMMENT;
  if (line.startsWith("<!", start)) return lexSpan(line, out, end, start, start + 2, ">", "meta") ? TEXT : DECLARATION;
  const nameStart = line.charAt(start + 1) === "/" ? start + 2 : start + 1;
  if (isAlpha(line.charAt(nameStart))) {
    out.pos = scanName(line, nameStart, end);
    emitRange(out, "title", nameStart, out.pos);
    return TAG;
  }
  out.pos = start + 1;
  return TEXT;
}

/** Attribute value after "=", or a stray value inside a tag. */
function lexValue(line: string, out: LineScanner, end: number): number {
  const start = out.pos;
  const c = line.charAt(start);
  if (isSpace(c)) {
    out.pos++;
    return AFTER_EQUALS;
  }
  if (c === '"') return lexSpan(line, out, end, start, start + 1, '"', "string") ? TAG : DOUBLE;
  if (c === "'") return lexSpan(line, out, end, start, start + 1, "'", "string") ? TAG : SINGLE;
  if (c === ">") {
    out.pos++;
    return TEXT;
  }
  let p = start + 1;
  while (p < end && !isSpace(line.charAt(p)) && line.charAt(p) !== ">") p++;
  out.pos = p;
  emitRange(out, "string", start, p);
  return TAG;
}

/** Inside a start or end tag: attribute names, "=", and the closing ">". */
function lexInTag(line: string, out: LineScanner, end: number): number {
  const start = out.pos;
  const c = line.charAt(start);
  if (isSpace(c) || c === "/") {
    out.pos++;
    return TAG;
  }
  if (c === ">") {
    out.pos++;
    return TEXT;
  }
  if (c === "=") {
    out.pos++;
    return AFTER_EQUALS;
  }
  if (c === '"' || c === "'") return lexValue(line, out, end);
  if (isNameChar(c)) {
    out.pos = scanName(line, start, end);
    emitRange(out, "attr", start, out.pos);
    return TAG;
  }
  // A "<" ends the broken tag and is lexed as text next.
  if (c === "<") return TEXT;
  out.pos++;
  return TAG;
}

export const htmlLexer: LineLexer<number> = {
  initial: TEXT,
  lexLine(line, state, out) {
    const end = lineEnd(line);
    let mode = state;
    while (out.pos < end) {
      const start = out.pos;
      if (mode === COMMENT) mode = lexSpan(line, out, end, start, start, "-->", "comment") ? TEXT : COMMENT;
      else if (mode === DECLARATION) mode = lexSpan(line, out, end, start, start, ">", "meta") ? TEXT : DECLARATION;
      else if (mode === DOUBLE) mode = lexSpan(line, out, end, start, start, '"', "string") ? TAG : DOUBLE;
      else if (mode === SINGLE) mode = lexSpan(line, out, end, start, start, "'", "string") ? TAG : SINGLE;
      else if (mode === TAG) mode = lexInTag(line, out, end);
      else if (mode === AFTER_EQUALS) mode = lexValue(line, out, end);
      else mode = lexText(line, out, end);
    }
    return mode;
  },
};
