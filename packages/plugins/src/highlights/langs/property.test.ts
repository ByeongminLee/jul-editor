import { describe, expect, it } from "vitest";
import type { HighlightRange } from "@jul-editor/core";
import { LiveTokenizer } from "../live-tokenizer.js";
import type { LineLexer } from "../runtime/lexer.js";
import { cssLexer } from "./css.js";
import { javascriptLexer, jsxLexer } from "./javascript.js";
import { jsonLexer } from "./json.js";
import { mulberry32 } from "./test-helpers.js";
import { tsxLexer, typescriptLexer } from "./typescript.js";

const ALPHABET = "\"'`/*\n${}<> ;x";

const SAMPLES: [string, LineLexer<any>, string][] = [
  [
    "json",
    jsonLexer,
    '{\n  "a": [1, -2.5e3, true, null],\n  // note\n  "b": "x\\"y" /* c\n d */\n}',
  ],
  [
    "css",
    cssLexer,
    ".btn:hover {\n  color: #fff; /* c\n d */\n  margin: 0 4px !important;\n}\n@media (max-width: 600px) { a { content: 'x'; } }",
  ],
  [
    "javascript",
    javascriptLexer,
    'const f = async (a) => {\n  const s = `x${a + "y"}\nz 한글😀`;\n  return /a\\/b/g.test(s) / 2; // c\n  /* b\n  */ return 0xff;\n};',
  ],
  ["jsx", jsxLexer, 'const v = <div className="x">{a}</div>;\nfoo(\'q\');'],
  [
    "typescript",
    typescriptLexer,
    "interface I { readonly x: number }\nlet y: Array<string> = [];\n// t\nclass C implements I {}",
  ],
  ["tsx", tsxLexer, 'const el = <div className="x">{`t${1}`}</div>;\ntype T = boolean;'],
];

// One random edit: insert a character from ALPHABET, or delete one character.
function randomEdit(text: string, rnd: () => number): string {
  const at = Math.floor(rnd() * (text.length + 1));
  if (rnd() < 0.3 && at < text.length) return text.slice(0, at) + text.slice(at + 1);
  const ch = ALPHABET[Math.floor(rnd() * ALPHABET.length)]!;
  return text.slice(0, at) + ch + text.slice(at);
}

const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLow = (code: number) => code >= 0xdc00 && code <= 0xdfff;

function expectWellFormed(ranges: HighlightRange[], text: string): void {
  let prevTo = 0;
  for (const r of ranges) {
    expect(r.from).toBeGreaterThanOrEqual(prevTo);
    expect(r.from).toBeLessThan(r.to);
    expect(r.to).toBeLessThanOrEqual(text.length);
    // A boundary must not fall between the two halves of a surrogate pair.
    for (const at of [r.from, r.to]) {
      const splitsPair = at > 0 && at < text.length && isHigh(text.charCodeAt(at - 1)) && isLow(text.charCodeAt(at));
      expect(splitsPair).toBe(false);
    }
    prevTo = r.to;
  }
}

describe("LiveTokenizer property: incremental equals fresh lex", () => {
  SAMPLES.forEach(([name, lexer, sample], index) => {
    it(`${name}: 300 seeded random edits keep ranges identical to a fresh tokenizer`, () => {
      const rnd = mulberry32(1000 + index);
      const incremental = new LiveTokenizer(lexer);
      let text = sample;
      incremental.update(text);
      for (let i = 0; i < 300; i++) {
        text = randomEdit(text, rnd);
        const got = incremental.update(text).ranges;
        const want = new LiveTokenizer(lexer).update(text).ranges;
        expect(got).toEqual(want);
        expectWellFormed(got, text);
      }
    });
  });
});
