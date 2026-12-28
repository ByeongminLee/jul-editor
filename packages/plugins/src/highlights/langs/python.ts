import { isDigit, isIdentStart, isSpace } from "../runtime/char-class.js";
import type { LineLexer } from "../runtime/lexer.js";
import type { LineScanner } from "../runtime/scanner.js";

// Python. State is the delimiter of a triple-quoted string left open at line end ("" when none).
// ponytail: f-strings are one string token, braces inside them are not highlighted.
// ponytail: single-quoted strings never continue onto the next line.

const KEYWORDS = new Set([
  "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else",
  "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not",
  "or", "pass", "raise", "return", "try", "while", "with", "yield",
]);
const LITERALS = new Set(["True", "False", "None"]);
const BUILT_INS = new Set([
  "abs", "all", "any", "bool", "dict", "enumerate", "filter", "float", "int", "isinstance", "len", "list",
  "map", "max", "min", "open", "print", "range", "set", "sorted", "str", "sum", "super", "tuple", "type", "zip",
]);
const STRING_PREFIXES = new Set(["r", "u", "b", "f", "br", "rb", "fr", "rf"]);
// Hex, octal, binary, decimal/float with `_` separators, exponent, and an imaginary `j` suffix.
const NUMBER = /0[xX][\da-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?[jJ]?/y;

function lineEnd(line: string): number {
  return line.endsWith("\r") ? line.length - 1 : line.length;
}

function emitRange(out: LineScanner, token: string, from: number, to: number): void {
  if (to > from) out.emit(token, from, to);
}

function nextNonSpace(line: string, from: number): string {
  let j = from;
  while (isSpace(line.charAt(j))) j++;
  return line.charAt(j);
}

/** Index just past `delim`, or -1 when it does not occur before `end`. A backslash skips the next character. */
function findClose(line: string, from: number, end: number, delim: string): number {
  let i = from;
  while (i < end) {
    const c = line.charAt(i);
    if (c === "\\") i += 2;
    else if (line.startsWith(delim, i)) return i + delim.length;
    else i++;
  }
  return -1;
}

/** Lexes a string token from `from` whose opening quote is at `quotePos`. Returns the triple delimiter left open, or "". */
function lexString(line: string, out: LineScanner, end: number, from: number, quotePos: number): string {
  const q = line.charAt(quotePos);
  const delim = line.startsWith(q.repeat(3), quotePos) ? q.repeat(3) : q;
  const close = findClose(line, quotePos + delim.length, end, delim);
  out.pos = close < 0 ? end : close;
  emitRange(out, "string", from, out.pos);
  return close < 0 && delim.length === 3 ? delim : "";
}

export const pythonLexer: LineLexer<string> = {
  initial: "",
  lexLine(line, state, out) {
    const end = lineEnd(line);
    let open = state;
    if (open !== "") {
      const close = findClose(line, 0, end, open);
      out.pos = close < 0 ? end : close;
      emitRange(out, "string", 0, out.pos);
      if (close >= 0) open = "";
    }
    // "def" or "class" when the previous token was that keyword: the next name is a function or a title.
    let pending = "";
    while (out.pos < end && open === "") {
      const start = out.pos;
      const c = line.charAt(start);
      if (isSpace(c)) {
        out.pos++;
      } else if (c === "#") {
        out.pos = end;
        emitRange(out, "comment", start, end);
      } else if (c === '"' || c === "'") {
        open = lexString(line, out, end, start, start);
        pending = "";
      } else if (c === "@" && isIdentStart(line.charAt(start + 1))) {
        out.pos = start + 1;
        out.scanIdentifier();
        while (line.charAt(out.pos) === "." && isIdentStart(line.charAt(out.pos + 1))) {
          out.pos++;
          out.scanIdentifier();
        }
        emitRange(out, "meta", start, out.pos);
        pending = "";
      } else if (isDigit(c) || (c === "." && isDigit(line.charAt(start + 1)))) {
        NUMBER.lastIndex = start;
        const m = NUMBER.exec(line);
        out.pos = start + (m ? m[0].length : 1);
        emitRange(out, "number", start, out.pos);
        pending = "";
      } else if (isIdentStart(c)) {
        out.scanIdentifier();
        const word = line.slice(start, out.pos);
        const next = line.charAt(out.pos);
        if ((next === '"' || next === "'") && STRING_PREFIXES.has(word.toLowerCase())) {
          open = lexString(line, out, end, start, out.pos);
          pending = "";
          continue;
        }
        let token: string | undefined;
        if (pending === "def") token = "function";
        else if (pending === "class") token = "title";
        else if (KEYWORDS.has(word)) token = "keyword";
        else if (LITERALS.has(word)) token = "literal";
        else if (BUILT_INS.has(word)) token = "built_in";
        else if (nextNonSpace(line, out.pos) === "(") token = "function";
        if (token) emitRange(out, token, start, out.pos);
        pending = word === "def" || word === "class" ? word : "";
      } else {
        out.pos++;
        pending = "";
      }
    }
    return open;
  },
};
