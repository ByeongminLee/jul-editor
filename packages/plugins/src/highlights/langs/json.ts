import type { LineLexer } from "../runtime/lexer.js";
import type { LineScanner } from "../runtime/scanner.js";
import { isSpace } from "../runtime/char-class.js";

// JSON with // and /* */ comments. State: 0 normal, 1 inside a block comment.
const NUMBER = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const WORD = /[A-Za-z_$][\w$]*/y;
// A string followed by a colon is an object key.
// ponytail: lookahead stays on the same line; a colon on the next line reads as a value.
const COLON = /\s*:/y;
const LITERALS = new Set(["true", "false", "null"]);

/** Returns the matched text if `re` (sticky) matches at `pos`, else "". */
function matchAt(re: RegExp, line: string, pos: number): string {
  re.lastIndex = pos;
  const m = re.exec(line);
  return m ? m[0] : "";
}

// Moves pos past the next block comment end, or to line end. Returns true when it closed.
function closeComment(s: LineScanner): boolean {
  const end = s.line.indexOf("*/", s.pos);
  s.pos = end < 0 ? s.line.length : end + 2;
  return end >= 0;
}

export const jsonLexer: LineLexer<number> = {
  initial: 0,
  lexLine(line, state, out) {
    let inComment = state === 1;
    while (!out.eof()) {
      const start = out.pos;
      if (inComment) {
        inComment = !closeComment(out);
        out.emit("comment", start, out.pos);
        continue;
      }
      const c = line.charAt(start);
      if (isSpace(c)) {
        out.pos++;
      } else if (line.startsWith("//", start)) {
        out.pos = line.length;
        out.emit("comment", start, out.pos);
      } else if (line.startsWith("/*", start)) {
        out.pos += 2;
        inComment = !closeComment(out);
        out.emit("comment", start, out.pos);
      } else if (c === '"') {
        out.scanQuoted('"');
        const isKey = matchAt(COLON, line, out.pos) !== "";
        out.emit(isKey ? "attr" : "string", start, out.pos);
      } else {
        const num = matchAt(NUMBER, line, start);
        const word = num ? "" : matchAt(WORD, line, start);
        if (num) {
          out.pos += num.length;
          out.emit("number", start, out.pos);
        } else if (word) {
          out.pos += word.length;
          if (LITERALS.has(word)) out.emit("literal", start, out.pos);
        } else {
          out.pos++;
        }
      }
    }
    return inComment ? 1 : 0;
  },
};
