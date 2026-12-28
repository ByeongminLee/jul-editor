import type { LineLexer } from "../runtime/lexer.js";
import type { LineScanner } from "../runtime/scanner.js";
import { isIdentPart, isIdentStart, isSpace } from "../runtime/char-class.js";

// CSS. State packs brace depth and the block-comment flag: depth * 2 + (inComment ? 1 : 0).
// Depth 0 is selector / at-rule prelude; depth > 0 is inside a declaration block.
const NUMBER = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:%|[a-z]+)?/iy;
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w-])/iy;
const IMPORTANT = /!\s*important/iy;
// ponytail: a property name is recognized only when its colon is on the same line.
const COLON = /\s*:/y;

function matchAt(re: RegExp, line: string, pos: number): string {
  re.lastIndex = pos;
  const m = re.exec(line);
  return m ? m[0] : "";
}

function closeComment(s: LineScanner): boolean {
  const end = s.line.indexOf("*/", s.pos);
  s.pos = end < 0 ? s.line.length : end + 2;
  return end >= 0;
}

/** Advances over an identifier at pos (leading "-" allowed, "-" allowed inside). */
function eatIdent(s: LineScanner): boolean {
  const line = s.line;
  let p = s.pos;
  while (line.charAt(p) === "-") p++;
  if (!isIdentStart(line.charAt(p))) return false;
  p++;
  while (p < line.length && (isIdentPart(line.charAt(p)) || line.charAt(p) === "-")) p++;
  s.pos = p;
  return true;
}

export const cssLexer: LineLexer<number> = {
  initial: 0,
  lexLine(line, state, out) {
    let depth = Math.floor(state / 2);
    let inComment = state % 2 === 1;
    while (!out.eof()) {
      const start = out.pos;
      const c = line.charAt(start);
      if (inComment) {
        inComment = !closeComment(out);
        out.emit("comment", start, out.pos);
      } else if (isSpace(c)) {
        out.pos++;
      } else if (line.startsWith("/*", start)) {
        out.pos += 2;
        inComment = !closeComment(out);
        out.emit("comment", start, out.pos);
      } else if (c === '"' || c === "'") {
        out.scanQuoted(c);
        out.emit("string", start, out.pos);
      } else if (c === "@") {
        out.pos++;
        if (eatIdent(out)) out.emit("keyword", start, out.pos);
      } else if (c === "!" && matchAt(IMPORTANT, line, start)) {
        out.pos += matchAt(IMPORTANT, line, start).length;
        out.emit("keyword", start, out.pos);
      } else if (c === "#" && depth > 0 && matchAt(HEX, line, start)) {
        out.pos += matchAt(HEX, line, start).length;
        out.emit("literal", start, out.pos);
      } else if (c === "#" || c === ".") {
        // The name after "#" or "." is picked up by the identifier branch below.
        out.pos++;
      } else if (matchAt(NUMBER, line, start)) {
        out.pos += matchAt(NUMBER, line, start).length;
        out.emit("number", start, out.pos);
      } else if (eatIdent(out)) {
        const prev = line.charAt(start - 1);
        let token: string | null = null;
        if (prev === "." || prev === "#") token = "title";
        else if (depth === 0) token = prev === ":" ? "attr" : "title";
        else if (matchAt(COLON, line, out.pos)) token = "attr";
        if (token) out.emit(token, start, out.pos);
      } else {
        out.pos++;
        // No identifier follows this run of hyphens. Skip to its last one, which may be the sign of a number.
        if (c === "-") while (line.charAt(out.pos) === "-" && line.charAt(out.pos + 1) === "-") out.pos++;
        if (c === "{") depth++;
        else if (c === "}") depth = Math.max(0, depth - 1);
      }
    }
    return depth * 2 + (inComment ? 1 : 0);
  },
};
