import { isIdentPart } from "../../runtime/char-class.js";
import type { LineScanner } from "../../runtime/scanner.js";

// Nesting modes; the top of the stack decides what the next character means.
//   B block comment   T template text   E "${" expression   R "{" code block
//   J JSX open tag    X JSX children    K JSX closing tag
export type Mode = "B" | "T" | "E" | "R" | "J" | "X" | "K";

// ponytail: deeper nesting is not pushed, so a later pop may remove an outer mode. Only pathological input reaches this.
export const MAX_DEPTH = 32;

export interface ScriptCtx {
  readonly line: string;
  /** Line length without a trailing "\r"; lexing stops here. */
  readonly lineEnd: number;
  readonly out: LineScanner;
  readonly ts: boolean;
  readonly jsx: boolean;
  readonly stack: Mode[];
  /** True when a "/" here starts a regex literal. */
  regexOk: boolean;
  /** Text of the last code token on this line ("value" for literals, "" at line start). */
  prev: string;
}

export function top(ctx: ScriptCtx): Mode | undefined {
  return ctx.stack[ctx.stack.length - 1];
}

export function push(ctx: ScriptCtx, mode: Mode): boolean {
  if (ctx.stack.length >= MAX_DEPTH) return false;
  ctx.stack.push(mode);
  return true;
}

export function replaceTop(ctx: ScriptCtx, mode: Mode): void {
  ctx.stack[ctx.stack.length - 1] = mode;
}

export function emit(ctx: ScriptCtx, token: string, from: number, to: number): void {
  if (to > from) ctx.out.emit(token, from, to);
}

/** `from` is the index after the opening quote. Returns the index after the closing quote, or lineEnd. */
export function quotedEnd(line: string, from: number, lineEnd: number, quote: string): number {
  let j = from;
  while (j < lineEnd) {
    const c = line.charAt(j);
    if (c === "\\") {
      j += 2;
      continue;
    }
    j++;
    if (c === quote) return j;
  }
  return lineEnd;
}

/** `from` must be an identifier start. Tag and attribute names may contain "-", "." and ":". */
export function scanTagName(line: string, from: number, lineEnd: number): number {
  let j = from + 1;
  while (j < lineEnd) {
    const c = line.charAt(j);
    if (!(isIdentPart(c) || c === "-" || c === "." || c === ":")) break;
    j++;
  }
  return j;
}

/** `start` is the opening "/". Returns the index after the flags, or -1 when the line ends first. */
// ponytail: a regex literal longer than this is read as division, so one "/" scans at most this far and a line of
// many unclosed "/" stays linear. Real code almost never has regex literals this long. Raise it if real regex literals get cut.
const REGEX_SCAN_MAX = 500;

export function scanRegexEnd(line: string, start: number, lineEnd: number): number {
  let inClass = false;
  let j = start + 1;
  const limit = Math.min(lineEnd, start + REGEX_SCAN_MAX);
  while (j < limit) {
    const c = line.charAt(j);
    if (c === "\\") {
      j += 2;
      continue;
    }
    if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) {
      j++;
      while (j < lineEnd && isIdentPart(line.charAt(j))) j++;
      return j;
    }
    j++;
  }
  return -1;
}
