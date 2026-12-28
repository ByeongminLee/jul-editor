import { isDigit, isIdentStart, isSpace } from "../runtime/char-class.js";
import type { LineLexer } from "../runtime/lexer.js";
import type { LineScanner } from "../runtime/scanner.js";

// Generic SQL. State: 0 normal, 1 inside a block comment, 2/3/4 inside a '...', "...", or `...` left open at line end.
// ponytail: a quote doubled across a line break reads as a close followed by a new open.
// ponytail: "..." is a string (MySQL style), not a quoted identifier.

const BLOCK = 1;
const QUOTES = ["'", '"', "`"];

const KEYWORDS = new Set([
  "add", "all", "alter", "and", "as", "asc", "between", "by", "case", "check", "column", "constraint", "create",
  "cross", "default", "delete", "desc", "distinct", "drop", "else", "end", "except", "exists", "foreign", "from",
  "full", "group", "having", "if", "in", "index", "inner", "insert", "intersect", "into", "is", "join", "key",
  "left", "like", "ilike", "limit", "not", "offset", "on", "or", "order", "outer", "primary", "recursive",
  "references", "returning", "right", "select", "set", "table", "then", "truncate", "union", "unique", "update",
  "using", "values", "view", "when", "where", "with",
]);
const LITERALS = new Set(["null", "true", "false"]);
const TYPES = new Set([
  "bigint", "blob", "bool", "boolean", "char", "date", "datetime", "decimal", "double", "float", "int",
  "integer", "json", "jsonb", "numeric", "real", "serial", "smallint", "text", "time", "timestamp", "tinyint",
  "uuid", "varchar",
]);
const NUMBER = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;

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

/** Index just past the closing `q`, or -1 when it does not occur before `end`. A doubled `q` is an escape. */
function findClose(line: string, from: number, end: number, q: string): number {
  let i = from;
  while (i < end) {
    if (line.charAt(i) !== q) i++;
    else if (line.charAt(i + 1) === q) i += 2;
    else return i + 1;
  }
  return -1;
}

export const sqlLexer: LineLexer<number> = {
  initial: 0,
  lexLine(line, state, out) {
    const end = lineEnd(line);
    let open = state;
    if (open === BLOCK) {
      const close = line.indexOf("*/", 0);
      out.pos = close < 0 ? end : close + 2;
      emitRange(out, "comment", 0, out.pos);
      if (close >= 0) open = 0;
    } else if (open >= 2) {
      const q = QUOTES[open - 2]!;
      const close = findClose(line, 0, end, q);
      out.pos = close < 0 ? end : close;
      emitRange(out, q === "`" ? "variable" : "string", 0, out.pos);
      if (close >= 0) open = 0;
    }
    while (out.pos < end && open === 0) {
      const start = out.pos;
      const c = line.charAt(start);
      const next = line.charAt(start + 1);
      if (isSpace(c)) {
        out.pos++;
      } else if (c === "-" && next === "-") {
        out.pos = end;
        emitRange(out, "comment", start, end);
      } else if (c === "/" && next === "*") {
        const close = line.indexOf("*/", start + 2);
        out.pos = close < 0 ? end : close + 2;
        if (close < 0) open = BLOCK;
        emitRange(out, "comment", start, out.pos);
      } else if (QUOTES.includes(c)) {
        const close = findClose(line, start + 1, end, c);
        out.pos = close < 0 ? end : close;
        if (close < 0) open = 2 + QUOTES.indexOf(c);
        emitRange(out, c === "`" ? "variable" : "string", start, out.pos);
      } else if (isDigit(c) || (c === "." && isDigit(next))) {
        NUMBER.lastIndex = start;
        const m = NUMBER.exec(line);
        out.pos = start + (m ? m[0].length : 1);
        emitRange(out, "number", start, out.pos);
      } else if (isIdentStart(c)) {
        out.scanIdentifier();
        const lower = line.slice(start, out.pos).toLowerCase();
        let token: string | undefined;
        if (LITERALS.has(lower)) token = "literal";
        else if (KEYWORDS.has(lower)) token = "keyword";
        else if (TYPES.has(lower)) token = "type";
        else if (nextNonSpace(line, out.pos) === "(") token = "function";
        if (token) emitRange(out, token, start, out.pos);
      } else {
        out.pos++;
      }
    }
    return open;
  },
};
