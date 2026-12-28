import { describe, expect, it } from "vitest";
import type { HighlightRange } from "@jul-editor/core";
import { LiveTokenizer } from "../live-tokenizer.js";
import type { LineLexer } from "../runtime/lexer.js";
import { bashLexer } from "./bash.js";
import { htmlLexer } from "./html.js";
import { markdownLexer } from "./markdown.js";
import { mulberry32 } from "./test-helpers.js";
import { pythonLexer } from "./python.js";
import { sqlLexer } from "./sql.js";
import { yamlLexer } from "./yaml.js";

// Each language gets its own alphabet so its special characters are exercised.
const SAMPLES: [string, LineLexer<any>, string, string][] = [
  [
    "html",
    htmlLexer,
    '<!DOCTYPE html>\n<div class="a" data-x=\'b\'>\n  <!-- c\n d --> &amp; <p>t 한글😀</p>\n</div>',
    '<>/!-="\'&;\n ap',
  ],
  [
    "python",
    pythonLexer,
    '@deco\ndef f(x=1):\n    """doc\n    line"""\n    return f"a{x}" # c 0x1f\nclass C:\n    pass',
    '#"\'\n@:(){}_.1xe\\ ',
  ],
  [
    "sql",
    sqlLexer,
    "SELECT COUNT(*) FROM t WHERE a = 'it''s' AND b IS NULL; -- c\n/* d\n e */ INSERT INTO t VALUES (1, 2.5e3);",
    "'-/*\n;(),.1 SELCTa",
  ],
  [
    "bash",
    bashLexer,
    '#!/bin/sh\nexport A="x $HOME" # c\nif [ -n "$A" ]; then echo \'${B}\' $# ; fi\nfunction f { echo "${C}"; }',
    '\'"$#{}\n;|()[]-= ech',
  ],
  [
    "yaml",
    yamlLexer,
    '---\nname: "a"\nlist: &x\n  - 1\nref: *x\ntext: |\n  one: two\n  # three\nflag: true # c',
    ":-#&*|\n\"'.[]{},! ta1",
  ],
  [
    "markdown",
    markdownLexer,
    "# Title\n\nsome **bold** and *em* and `code` 한글😀.\n\n> quote\n\n[docs](https://x.y/z)\n\n```js\nconst a = **1**;\n```\n- item",
    "`*_#>-[]()\n!:/ .te",
  ],
];

// One random edit: insert a character from the alphabet, or delete one character.
function randomEdit(text: string, alphabet: string, rnd: () => number): string {
  const at = Math.floor(rnd() * (text.length + 1));
  if (rnd() < 0.3 && at < text.length) return text.slice(0, at) + text.slice(at + 1);
  const ch = alphabet[Math.floor(rnd() * alphabet.length)]!;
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

describe("LiveTokenizer property: incremental equals fresh lex (batch 2)", () => {
  SAMPLES.forEach(([name, lexer, sample, alphabet], index) => {
    it(`${name}: 300 seeded random edits keep ranges identical to a fresh tokenizer`, () => {
      const rnd = mulberry32(2000 + index);
      const incremental = new LiveTokenizer(lexer);
      let text = sample;
      incremental.update(text);
      for (let i = 0; i < 300; i++) {
        text = randomEdit(text, alphabet, rnd);
        const got = incremental.update(text).ranges;
        const want = new LiveTokenizer(lexer).update(text).ranges;
        expect(got).toEqual(want);
        expectWellFormed(got, text);
      }
    });
  });
});
