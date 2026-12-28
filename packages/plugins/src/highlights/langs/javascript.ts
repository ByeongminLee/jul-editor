import { isDigit, isIdentStart, isSpace } from "../runtime/char-class.js";
import type { LineLexer } from "../runtime/lexer.js";
import {
  emit,
  push,
  quotedEnd,
  scanRegexEnd,
  scanTagName,
  top,
  type Mode,
  type ScriptCtx,
} from "./script/context.js";
import {
  BUILT_INS,
  DECL_WORDS,
  JS_KEYWORDS,
  LITERALS,
  REGEX_AFTER,
  TS_KEYWORDS,
  TS_TYPE_NAMES,
  TYPE_PREFIX,
} from "./script/keywords.js";
import { lexJsx } from "./script/jsx.js";
import { runTemplate } from "./script/template.js";

export interface ScriptOptions {
  ts: boolean;
  jsx: boolean;
}

// State is one flag char, then the mode stack (see script/context.ts).
// The flag says whether a regex may start at the line start, which depends on the previous line's last token.
const REGEX_OK = "r";
const NO_REGEX = "-";
// In TSX, "<T,", "<T =" and "<T extends X" open type parameters, while "<a extends=" and "<a extends>" are still tags.
const TYPE_PARAMS = /<(?:const\s+)?[$\w\p{L}]+(?:\s*[,=]|\s+extends(?![\w$-])\s*(?![=>/\s]))/uy;

export function createScriptLexer(opts: ScriptOptions): LineLexer<string> {
  return {
    initial: REGEX_OK,
    lexLine(line, state, out) {
      const ctx: ScriptCtx = {
        line,
        lineEnd: line.endsWith("\r") ? line.length - 1 : line.length,
        out,
        ts: opts.ts,
        jsx: opts.jsx,
        stack: state.slice(1).split("") as Mode[],
        regexOk: state.charAt(0) === REGEX_OK,
        prev: "",
      };
      lexRest(ctx);
      return (ctx.regexOk ? REGEX_OK : NO_REGEX) + ctx.stack.join("");
    },
  };
}

export const javascriptLexer = createScriptLexer({ ts: false, jsx: false });
export const jsxLexer = createScriptLexer({ ts: false, jsx: true });

function lexRest(ctx: ScriptCtx): void {
  const { out } = ctx;
  while (out.pos < ctx.lineEnd) {
    const mode = top(ctx);
    if (mode === "B") lexBlockRest(ctx);
    else if (mode === "T") runTemplate(ctx, out.pos, out.pos);
    else if (mode === "J" || mode === "X" || mode === "K") lexJsx(ctx, mode);
    else lexCode(ctx);
  }
}

// Continues a block comment left open on an earlier line.
function lexBlockRest(ctx: ScriptCtx): void {
  const { out } = ctx;
  const end = ctx.line.indexOf("*/", out.pos);
  const to = end < 0 ? ctx.lineEnd : end + 2;
  emit(ctx, "comment", out.pos, to);
  out.pos = to;
  if (end >= 0) ctx.stack.pop();
}

function lexCode(ctx: ScriptCtx): void {
  const { line, out, lineEnd } = ctx;
  const start = out.pos;
  const c = line.charAt(start);
  const next = line.charAt(start + 1);

  if (isSpace(c)) {
    out.pos++;
  } else if (c === "/" && next === "/") {
    out.pos = lineEnd;
    emit(ctx, "comment", start, lineEnd);
  } else if (c === "/" && next === "*") {
    const end = line.indexOf("*/", start + 2);
    if (end < 0) push(ctx, "B");
    out.pos = end < 0 ? lineEnd : end + 2;
    emit(ctx, "comment", start, out.pos);
  } else if (c === '"' || c === "'") {
    out.pos = quotedEnd(line, start + 1, lineEnd, c);
    emitValue(ctx, "string", start);
  } else if (c === "`") {
    if (push(ctx, "T")) runTemplate(ctx, start, start + 1);
    else out.pos = start + 1;
    ctx.prev = "value";
  } else if (isDigit(c) || (c === "." && isDigit(next))) {
    out.scanNumber();
    emitValue(ctx, "number", start);
  } else if (isIdentStart(c)) {
    out.scanIdentifier();
    classifyWord(ctx, start, out.pos);
  } else if (c === "/" && ctx.regexOk && regexEnd(ctx, start) > 0) {
    out.pos = regexEnd(ctx, start);
    emitValue(ctx, "string", start);
  } else if (c === "/") {
    operator(ctx, c, start + 1, true);
  } else if (c === "<" && ctx.jsx && ctx.regexOk) {
    lexTagOpen(ctx, start);
  } else if (c === "{") {
    push(ctx, "R");
    operator(ctx, c, start + 1, true);
  } else if (c === "}") {
    const t = top(ctx);
    if (t === "R" || t === "E") ctx.stack.pop();
    operator(ctx, c, start + 1, true);
  } else if (c === ")" || c === "]") {
    operator(ctx, c, start + 1, false);
  } else if ((c === "+" || c === "-") && next === c) {
    operator(ctx, c, start + 2, false);
  } else {
    operator(ctx, c, start + 1, c !== ".");
  }
}

function regexEnd(ctx: ScriptCtx, start: number): number {
  return scanRegexEnd(ctx.line, start, ctx.lineEnd);
}

// Emits a literal token and marks the previous token as a value (no regex after it).
function emitValue(ctx: ScriptCtx, token: string, start: number): void {
  emit(ctx, token, start, ctx.out.pos);
  ctx.regexOk = false;
  ctx.prev = "value";
}

// Moves past a punctuation token. `regexAfter` says whether a regex may start after it.
function operator(ctx: ScriptCtx, c: string, to: number, regexAfter: boolean): void {
  ctx.out.pos = to;
  ctx.regexOk = regexAfter;
  ctx.prev = c;
}

function isTypeParams(line: string, start: number): boolean {
  TYPE_PARAMS.lastIndex = start;
  return TYPE_PARAMS.test(line);
}

// A "<" where an expression may start opens a JSX tag, or a fragment with "<>".
function lexTagOpen(ctx: ScriptCtx, start: number): void {
  const next = ctx.line.charAt(start + 1);
  if (next === ">") {
    push(ctx, "X");
    ctx.out.pos = start + 2;
  } else if (isIdentStart(next) && !(ctx.ts && isTypeParams(ctx.line, start))) {
    const end = scanTagName(ctx.line, start + 1, ctx.lineEnd);
    emit(ctx, "title", start + 1, end);
    push(ctx, "J");
    ctx.out.pos = end;
  } else {
    operator(ctx, "<", start + 1, true);
    return;
  }
  ctx.regexOk = false;
  ctx.prev = "value";
}

function nextNonBlank(line: string, from: number): string {
  let j = from;
  while (line.charAt(j) === " " || line.charAt(j) === "\t") j++;
  return line.charAt(j);
}

function classifyWord(ctx: ScriptCtx, start: number, end: number): void {
  const { line, prev } = ctx;
  const word = line.slice(start, end);
  const isCall = nextNonBlank(line, end) === "(";
  let token: string | undefined;
  if (prev === ".") {
    if (isCall) token = "function";
  } else if (ctx.ts && TS_TYPE_NAMES.has(word) && TYPE_PREFIX.has(prev)) {
    token = "type";
  } else if (JS_KEYWORDS.has(word) || (ctx.ts && TS_KEYWORDS.has(word))) {
    token = "keyword";
  } else if (LITERALS.has(word)) {
    token = "literal";
  } else if (DECL_WORDS.has(prev) || prev === "new") {
    token = "title";
  } else if (isCall) {
    token = "function";
  } else if (BUILT_INS.has(word)) {
    token = "built_in";
  }
  if (token) emit(ctx, token, start, end);
  ctx.regexOk = REGEX_AFTER.has(word) && prev !== ".";
  ctx.prev = word;
}
