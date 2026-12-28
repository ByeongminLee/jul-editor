import { describe, expect, it } from "vitest";
import { LineScanner } from "./scanner.js";

// Assumptions (from f3-design.md): pos is the line-local cursor; peek(n) looks at
// pos + n and returns "" past the end of the line; eat(s) advances on match and
// returns true; scanQuoted expects the opening quote at pos, consumes through the
// closing quote, and returns false (pos at line end) when unterminated;
// emit(token, from, to) takes line-local offsets and stores absolute ones
// (lineOffset added) in `tokens`.

describe("LineScanner basics", () => {
  it("starts at pos 0 and reports eof only after the last character", () => {
    const s = new LineScanner("ab", 0);
    expect(s.pos).toBe(0);
    expect(s.eof()).toBe(false);
    s.pos = 2;
    expect(s.eof()).toBe(true);
  });

  it("peek(n) returns the character n ahead of pos without advancing", () => {
    const s = new LineScanner("abc", 0);
    expect(s.peek()).toBe("a");
    expect(s.peek(1)).toBe("b");
    expect(s.peek(2)).toBe("c");
    expect(s.pos).toBe(0);
  });

  it("peek past the end of the line returns an empty string", () => {
    const s = new LineScanner("ab", 0);
    expect(s.peek(5)).toBe("");
    s.pos = 2;
    expect(s.peek()).toBe("");
  });

  it("startsWith checks at pos without advancing", () => {
    const s = new LineScanner("/* x", 0);
    expect(s.startsWith("/*")).toBe(true);
    expect(s.startsWith("*/")).toBe(false);
    expect(s.pos).toBe(0);
  });

  it("eat advances past a match and returns true; a miss leaves pos alone", () => {
    const s = new LineScanner("=>x", 0);
    expect(s.eat("=>")).toBe(true);
    expect(s.pos).toBe(2);
    expect(s.eat("=>")).toBe(false);
    expect(s.pos).toBe(2);
  });

  it("scanWhile advances over every character satisfying the predicate", () => {
    const s = new LineScanner("   abc", 0);
    s.scanWhile((c) => c === " ");
    expect(s.pos).toBe(3);
    s.scanWhile((c) => /[a-z]/.test(c));
    expect(s.pos).toBe(6);
    expect(s.eof()).toBe(true);
  });
});

describe("LineScanner.scanIdentifier", () => {
  it("scans ASCII identifiers including $ and _ and digits after the first char", () => {
    const s = new LineScanner("$a_1 b", 0);
    s.scanIdentifier();
    expect(s.pos).toBe(4);
  });

  it("scans Hangul identifiers", () => {
    const s = new LineScanner("변수값 = 1", 0);
    s.scanIdentifier();
    expect(s.pos).toBe(3);
  });

  it("does not start an identifier on a digit", () => {
    const s = new LineScanner("1abc", 0);
    s.scanIdentifier();
    expect(s.pos).toBe(0);
  });
});

describe("LineScanner.scanNumber", () => {
  it.each([
    ["0x1F", 4],
    ["1_000", 5],
    ["1.5e-3", 6],
    ["10n", 3],
    ["42;", 2],
  ])("scans the number in %j and stops at pos %i", (src, end) => {
    const s = new LineScanner(src, 0);
    s.scanNumber();
    expect(s.pos).toBe(end);
  });
});

describe("LineScanner.scanQuoted", () => {
  it("consumes a plain quoted string and returns true", () => {
    const s = new LineScanner('"hi" rest', 0);
    expect(s.scanQuoted('"')).toBe(true);
    expect(s.pos).toBe(4);
  });

  it("skips an escaped quote inside the string", () => {
    // source text: "a\"b"
    const src = '"a\\"b" tail';
    const s = new LineScanner(src, 0);
    expect(s.scanQuoted('"')).toBe(true);
    expect(s.pos).toBe(6);
    expect(src.slice(0, s.pos)).toBe('"a\\"b"');
  });

  it("honours a custom escape character", () => {
    // source text: 'a''b' with escape "'" would be unusual; use escape "!" : 'a!'b'
    const src = "'a!'b' end";
    const s = new LineScanner(src, 0);
    expect(s.scanQuoted("'", "!")).toBe(true);
    expect(s.pos).toBe(6);
  });

  it("returns false for an unterminated string and leaves pos at the line end", () => {
    const s = new LineScanner('"never closed', 0);
    expect(s.scanQuoted('"')).toBe(false);
    expect(s.eof()).toBe(true);
  });

  it("returns false when the only quote after an escape is itself escaped", () => {
    // source text: "abc\"  (the closing quote is escaped, so the string is open)
    const s = new LineScanner('"abc\\"', 0);
    expect(s.scanQuoted('"')).toBe(false);
    expect(s.eof()).toBe(true);
  });
});

describe("LineScanner.emit", () => {
  it("records a HighlightRange with offsets shifted by lineOffset", () => {
    const s = new LineScanner("let x", 10);
    s.emit("keyword", 0, 3);
    expect(s.tokens).toEqual([{ from: 10, to: 13, token: "keyword" }]);
  });

  it("accumulates tokens in emit order", () => {
    const s = new LineScanner("let x", 100);
    s.emit("keyword", 0, 3);
    s.emit("variable", 4, 5);
    expect(s.tokens).toEqual([
      { from: 100, to: 103, token: "keyword" },
      { from: 104, to: 105, token: "variable" },
    ]);
  });
});
