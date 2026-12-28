import { isDigit, isSpace } from "../runtime/char-class.js";
import type { LineLexer } from "../runtime/lexer.js";
import type { LineScanner } from "../runtime/scanner.js";

// Bash / POSIX shell. State: 0 normal, 1 inside '...' left open at line end, 2 inside "..." left open at line end.
// Command position (where a command name may appear) is reset to true at each line start.
// ponytail: heredoc bodies are lexed as code, and a "\" continuation does not carry command position.

const SINGLE = 1;
const DOUBLE = 2;

const KEYWORDS = new Set([
  "if", "then", "else", "elif", "fi", "for", "while", "until", "do", "done", "case", "esac", "in", "function",
  "select", "time", "{", "}", "!",
]);
// Keywords after which a command name follows.
const COMMAND_KEYWORDS = new Set(["if", "then", "else", "elif", "while", "until", "do", "time", "{", "!"]);
const BUILT_INS = new Set([
  "alias", "builtin", "cd", "command", "declare", "echo", "eval", "exec", "exit", "export", "false", "getopts",
  "hash", "kill", "let", "local", "ls", "popd", "printf", "pushd", "pwd", "read", "readonly", "return", "set",
  "shift", "source", "test", "trap", "true", "type", "typeset", "ulimit", "umask", "unalias", "unset", "wait",
]);
// Characters that end a bare word.
const STOPS = " \t\r\n;&|()<>\"'`$";
const NAME_START = /[A-Za-z_]/;
const NAME_PART = /[A-Za-z0-9_]/;
const SPECIAL = /[#?$!@*-]/;

function lineEnd(line: string): number {
  return line.endsWith("\r") ? line.length - 1 : line.length;
}

function emitRange(out: LineScanner, token: string, from: number, to: number): void {
  if (to > from) out.emit(token, from, to);
}

/** End index of the parameter expansion starting with "$" at pos, or -1 when none starts there. */
function variableEnd(line: string, pos: number, end: number): number {
  const c = line.charAt(pos + 1);
  if (c === "{") {
    const close = line.indexOf("}", pos + 2);
    return close < 0 || close >= end ? end : close + 1;
  }
  if (NAME_START.test(c)) {
    let p = pos + 2;
    while (p < end && NAME_PART.test(line.charAt(p))) p++;
    return p;
  }
  if (isDigit(c) || SPECIAL.test(c)) return pos + 2;
  return -1;
}

/** Lexes a double-quoted string body from `from`. Variables split the string token. Returns true when the closing quote was consumed. */
function lexDouble(line: string, out: LineScanner, end: number, from: number, tokenStart: number): boolean {
  let runFrom = tokenStart;
  out.pos = from;
  while (out.pos < end) {
    const c = line.charAt(out.pos);
    if (c === "\\") {
      out.pos += 2;
    } else if (c === '"') {
      out.pos++;
      emitRange(out, "string", runFrom, out.pos);
      return true;
    } else if (c === "$" && variableEnd(line, out.pos, end) > 0) {
      const vEnd = variableEnd(line, out.pos, end);
      emitRange(out, "string", runFrom, out.pos);
      emitRange(out, "variable", out.pos, vEnd);
      out.pos = vEnd;
      runFrom = vEnd;
    } else {
      out.pos++;
    }
  }
  out.pos = end;
  emitRange(out, "string", runFrom, end);
  return false;
}

/** True when the text after pos, skipping blanks, starts with "()" (a function definition). */
function isFunctionParens(line: string, pos: number): boolean {
  let j = pos;
  while (line.charAt(j) === " " || line.charAt(j) === "\t") j++;
  return line.startsWith("()", j);
}

export const bashLexer: LineLexer<number> = {
  initial: 0,
  lexLine(line, state, out) {
    const end = lineEnd(line);
    let open = state;
    if (open === SINGLE) {
      const close = line.indexOf("'");
      const closed = close >= 0 && close < end;
      out.pos = closed ? close + 1 : end;
      emitRange(out, "string", 0, out.pos);
      if (closed) open = 0;
    } else if (open === DOUBLE) {
      if (lexDouble(line, out, end, 0, 0)) open = 0;
    }

    let cmd = true;
    let pendingFunction = false;
    while (out.pos < end && open === 0) {
      const start = out.pos;
      const c = line.charAt(start);
      if (isSpace(c)) {
        out.pos++;
      } else if (c === "#" && (start === 0 || isSpace(line.charAt(start - 1)) || ";&|()<>".includes(line.charAt(start - 1)))) {
        out.pos = end;
        emitRange(out, "comment", start, end);
      } else if (c === "'") {
        const close = line.indexOf("'", start + 1);
        const closed = close >= 0 && close < end;
        out.pos = closed ? close + 1 : end;
        if (!closed) open = SINGLE;
        emitRange(out, "string", start, out.pos);
      } else if (c === '"') {
        open = lexDouble(line, out, end, start + 1, start) ? 0 : DOUBLE;
      } else if (c === "$") {
        const vEnd = variableEnd(line, start, end);
        if (vEnd > 0) {
          out.pos = vEnd;
          emitRange(out, "variable", start, vEnd);
        } else {
          out.pos++;
        }
      } else if (";&|(".includes(c)) {
        out.pos++;
        cmd = true;
      } else if (c === "<" || c === ">" || c === "`" || c === ")") {
        out.pos++;
        cmd = false;
      } else {
        let p = start + 1;
        while (p < end && !STOPS.includes(line.charAt(p))) p++;
        out.pos = p;
        const word = line.slice(start, p);
        let token: string | undefined;
        if (KEYWORDS.has(word)) {
          token = "keyword";
          pendingFunction = word === "function";
          cmd = COMMAND_KEYWORDS.has(word);
        } else if (pendingFunction) {
          token = "function";
          pendingFunction = false;
          cmd = false;
        } else if (/^\d+$/.test(word)) {
          token = "number";
          cmd = false;
        } else if (cmd && BUILT_INS.has(word)) {
          token = "built_in";
          cmd = false;
        } else if (cmd && isFunctionParens(line, p)) {
          token = "function";
          cmd = false;
        } else {
          cmd = false;
        }
        if (token) emitRange(out, token, start, p);
      }
    }
    return open;
  },
};
