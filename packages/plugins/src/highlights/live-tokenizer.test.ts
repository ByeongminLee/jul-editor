import { describe, expect, it } from "vitest";
import type { HighlightRange } from "@jul-editor/core";
import { LiveTokenizer } from "./live-tokenizer.js";
import type { LineLexer } from "./runtime/lexer.js";
import type { LineScanner } from "./runtime/scanner.js";

// A TINY test-only lexer. State 0 = normal, 1 = inside a block comment.
// Emits "comment" for /* ... */ (possibly spanning lines) and "keyword" for the word "let".
const tiny: LineLexer<number> = {
  initial: 0,
  lexLine(line: string, state: number, out: LineScanner): number {
    let i = 0;
    let s = state;
    while (i < line.length) {
      if (s === 1) {
        const end = line.indexOf("*/", i);
        if (end < 0) {
          out.emit("comment", i, line.length);
          return 1;
        }
        out.emit("comment", i, end + 2);
        i = end + 2;
        s = 0;
        continue;
      }
      if (line.startsWith("/*", i)) {
        const end = line.indexOf("*/", i + 2);
        if (end < 0) {
          out.emit("comment", i, line.length);
          return 1;
        }
        out.emit("comment", i, end + 2);
        i = end + 2;
        continue;
      }
      if (/[A-Za-z]/.test(line[i]!)) {
        let j = i;
        while (j < line.length && /[A-Za-z]/.test(line[j]!)) j++;
        if (line.slice(i, j) === "let") out.emit("keyword", i, j);
        i = j;
        continue;
      }
      i++;
    }
    return s;
  },
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertWellFormed(ranges: HighlightRange[], length: number): void {
  let prevTo = 0;
  for (const r of ranges) {
    expect(r.from).toBeGreaterThanOrEqual(0);
    expect(r.to).toBeGreaterThan(r.from);
    expect(r.to).toBeLessThanOrEqual(length);
    expect(r.from).toBeGreaterThanOrEqual(prevTo);
    prevTo = r.to;
  }
}

describe("LiveTokenizer full lex", () => {
  it("lexes keywords and single-line comments with absolute offsets", () => {
    const code = "let x\n/* a */ let y";
    const { ranges } = new LiveTokenizer(tiny).update(code);
    expect(ranges).toEqual([
      { from: 0, to: 3, token: "keyword" },
      { from: 6, to: 13, token: "comment" },
      { from: 14, to: 17, token: "keyword" },
    ]);
    for (const r of ranges) expect(code.slice(r.from, r.to)).toBe(r.token === "keyword" ? "let" : "/* a */");
  });

  it("propagates a block comment's state across lines", () => {
    const code = "let x\n/* a\nb */ let y";
    // line 1 at 0, line 2 "/* a" at 6, line 3 "b */ let y" at 11
    const { ranges } = new LiveTokenizer(tiny).update(code);
    expect(ranges).toEqual([
      { from: 0, to: 3, token: "keyword" },
      { from: 6, to: 10, token: "comment" },
      { from: 11, to: 15, token: "comment" },
      { from: 16, to: 19, token: "keyword" },
    ]);
  });

  it("returns no ranges for plain text without keywords or comments", () => {
    expect(new LiveTokenizer(tiny).update("x y\nz").ranges).toEqual([]);
  });

  it("keeps correct offsets for CRLF line endings", () => {
    const code = "let a\r\nlet b\r\n";
    const { ranges } = new LiveTokenizer(tiny).update(code);
    expect(ranges).toEqual([
      { from: 0, to: 3, token: "keyword" },
      { from: 7, to: 10, token: "keyword" },
    ]);
    for (const r of ranges) expect(code.slice(r.from, r.to)).toBe("let");
  });
});

describe("LiveTokenizer incremental update", () => {
  it("relexes to a result deep-equal to a fresh tokenizer across 300 seeded random edits", () => {
    const rnd = mulberry32(0x5eed);
    const alphabet = "let /**/ x\n";
    let code = "let x\n/* a */\n";
    const inc = new LiveTokenizer(tiny);
    inc.update(code);

    for (let step = 0; step < 300; step++) {
      const doInsert = code.length === 0 || rnd() < 0.5;
      if (doInsert) {
        const at = Math.floor(rnd() * (code.length + 1));
        const ch = alphabet[Math.floor(rnd() * alphabet.length)]!;
        code = code.slice(0, at) + ch + code.slice(at);
      } else {
        const at = Math.floor(rnd() * code.length);
        code = code.slice(0, at) + code.slice(at + 1);
      }

      const incremental = inc.update(code).ranges;
      const fresh = new LiveTokenizer(tiny).update(code).ranges;
      expect(incremental, `step ${step} code=${JSON.stringify(code)}`).toEqual(fresh);
      assertWellFormed(incremental, code.length);
    }
  });

  it("relexes fewer than 5 lines for a one-char edit in the middle of a 500-line file", () => {
    const code = "let x\n".repeat(500);
    const inc = new LiveTokenizer(tiny);
    inc.update(code);

    // line 250 starts at offset 1500; "let x" -> the x sits at 1502
    const edited = code.slice(0, 1502) + "y" + code.slice(1503);
    const { ranges, relexedLines } = inc.update(edited);
    expect(relexedLines).toBeLessThan(5);
    expect(ranges).toEqual(new LiveTokenizer(tiny).update(edited).ranges);
  });

  it("returns ranges that are sorted, non-overlapping and inside the code bounds", () => {
    const code = "let a /* b */ let\n/* c\n*/let d";
    const { ranges } = new LiveTokenizer(tiny).update(code);
    assertWellFormed(ranges, code.length);
  });
});
