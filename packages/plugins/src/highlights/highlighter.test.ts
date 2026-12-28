import { describe, expect, it, vi } from "vitest";
import type { HighlightRange, Highlighter } from "@jul-editor/core";
import { createJulHighlighter } from "./highlighter.js";
import { getLexer } from "./langs/index.js";
import { LiveTokenizer } from "./live-tokenizer.js";

/** Ground truth: a fresh full lex of `code` with the canonical lexer for `lang`. */
function fresh(lang: string, code: string): HighlightRange[] {
  const lexer = getLexer(lang);
  if (!lexer) throw new Error(`no lexer for ${lang}`);
  return new LiveTokenizer(lexer).update(code).ranges;
}

/** The highlighter contract is synchronous for the built-in path: fail if it returns a Promise. */
function sync(result: HighlightRange[] | Promise<HighlightRange[]>): HighlightRange[] {
  expect(Array.isArray(result)).toBe(true);
  return result as HighlightRange[];
}

function makeFallback(result: HighlightRange[] = []) {
  return {
    highlight: vi.fn(() => result),
    release: vi.fn(),
  } satisfies Highlighter & { highlight: unknown; release: unknown };
}

const TS_V1 = 'const a = "x";\nlet b = 2;\n';
const TS_V2 = 'const a = "x";\nlet b = 22;\n';
const TS_V3 = 'const a = "xy";\nlet b = 22;\n';
const TS_V4 = 'const a = "xy";\nlet b = 22; /*\n';
const JSON_V1 = '{"a": [1, true, null], "b": "s"}';

describe("createJulHighlighter", () => {
  it("returns ranges synchronously for a supported language without a key", () => {
    const hl = createJulHighlighter();
    expect(sync(hl.highlight(TS_V1, "ts"))).toEqual(fresh("ts", TS_V1));
  });

  it("keeps keyless calls independent of each other", () => {
    const hl = createJulHighlighter();
    sync(hl.highlight(TS_V1, "ts"));
    expect(sync(hl.highlight(TS_V3, "ts"))).toEqual(fresh("ts", TS_V3));
  });

  it("returns correct ranges for three successive one-edit updates with the same key", () => {
    const hl = createJulHighlighter();
    expect(sync(hl.highlight(TS_V1, "ts", "block-1"))).toEqual(fresh("ts", TS_V1));
    expect(sync(hl.highlight(TS_V2, "ts", "block-1"))).toEqual(fresh("ts", TS_V2));
    expect(sync(hl.highlight(TS_V3, "ts", "block-1"))).toEqual(fresh("ts", TS_V3));
    // the third edit opens a block comment that runs to the end of the code
    expect(sync(hl.highlight(TS_V4, "ts", "block-1"))).toEqual(fresh("ts", TS_V4));
  });

  it("keeps different keys independent when their calls are interleaved", () => {
    const hl = createJulHighlighter();
    expect(sync(hl.highlight(TS_V1, "ts", "a"))).toEqual(fresh("ts", TS_V1));
    expect(sync(hl.highlight(JSON_V1, "json", "b"))).toEqual(fresh("json", JSON_V1));
    expect(sync(hl.highlight(TS_V2, "ts", "a"))).toEqual(fresh("ts", TS_V2));
    expect(sync(hl.highlight(JSON_V1, "json", "b"))).toEqual(fresh("json", JSON_V1));
  });

  it("returns json results when the same key switches from ts to json", () => {
    const hl = createJulHighlighter();
    sync(hl.highlight(TS_V1, "ts", "k"));
    expect(sync(hl.highlight(JSON_V1, "json", "k"))).toEqual(fresh("json", JSON_V1));
  });

  it("resolves language names case-insensitively and through aliases", () => {
    const hl = createJulHighlighter();
    expect(sync(hl.highlight(TS_V1, "TS"))).toEqual(fresh("ts", TS_V1));
    expect(sync(hl.highlight("const el = <b>hi</b>;", "jsx"))).toEqual(fresh("jsx", "const el = <b>hi</b>;"));
    expect(sync(hl.highlight(JSON_V1, "JSON"))).toEqual(fresh("json", JSON_V1));
    expect(sync(hl.highlight("a { color: red; }", "Css"))).toEqual(fresh("css", "a { color: red; }"));
  });

  it("returns non-empty ranges for a supported language with tokens", () => {
    const hl = createJulHighlighter();
    expect(sync(hl.highlight(TS_V1, "TS")).length).toBeGreaterThan(0);
  });

  it("delegates an unsupported language to the fallback and returns its result", () => {
    const expected: HighlightRange[] = [{ from: 0, to: 6, token: "keyword" }];
    const fallback = makeFallback(expected);
    const hl = createJulHighlighter({ fallback });
    const result = hl.highlight("SELECT 1", "cobol", "k");
    expect(result).toBe(expected);
    expect(fallback.highlight).toHaveBeenCalledWith("SELECT 1", "cobol", "k");
  });

  it("returns [] for an unsupported language when there is no fallback", () => {
    const hl = createJulHighlighter();
    expect(sync(hl.highlight("SELECT 1", "cobol", "k"))).toEqual([]);
  });

  it("returns [] and does not call the fallback for the empty language", () => {
    const fallback = makeFallback([{ from: 0, to: 1, token: "keyword" }]);
    const hl = createJulHighlighter({ fallback });
    expect(sync(hl.highlight(TS_V1, "", "k"))).toEqual([]);
    expect(fallback.highlight).not.toHaveBeenCalled();
  });

  it("returns [] and does not call the fallback for plaintext", () => {
    const fallback = makeFallback([{ from: 0, to: 1, token: "keyword" }]);
    const hl = createJulHighlighter({ fallback });
    expect(sync(hl.highlight(TS_V1, "plaintext", "k"))).toEqual([]);
    expect(fallback.highlight).not.toHaveBeenCalled();
  });

  it("forwards release(key) to the fallback", () => {
    const fallback = makeFallback();
    const hl = createJulHighlighter({ fallback });
    hl.release?.("k");
    expect(fallback.release).toHaveBeenCalledWith("k");
  });

  it("returns correct ranges after release(key) for the same key", () => {
    const hl = createJulHighlighter({ fallback: makeFallback() });
    sync(hl.highlight(TS_V1, "ts", "k"));
    hl.release?.("k");
    expect(sync(hl.highlight(TS_V2, "ts", "k"))).toEqual(fresh("ts", TS_V2));
  });
});
