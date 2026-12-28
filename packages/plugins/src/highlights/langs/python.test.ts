import { describe, expect, it } from "vitest";
import { pythonLexer } from "./python.js";
import { tok, withoutPunct } from "./test-helpers.js";

const sig = (code: string) => withoutPunct(tok(pythonLexer, code));

const KEYWORDS = [
  "def",
  "class",
  "return",
  "if",
  "elif",
  "else",
  "for",
  "in",
  "while",
  "import",
  "from",
  "as",
  "with",
  "lambda",
  "yield",
  "async",
  "await",
  "pass",
];

describe("pythonLexer", () => {
  it("emits each reserved keyword as keyword", () => {
    for (const kw of KEYWORDS) {
      expect(sig(kw)).toEqual([[kw, "keyword"]]);
    }
  });

  it("emits True, False and None as literal, not keyword", () => {
    expect(sig("True False None")).toEqual([
      ["True", "literal"],
      ["False", "literal"],
      ["None", "literal"],
    ]);
  });

  it("emits single, double quoted strings and f-strings as string", () => {
    expect(sig("'a' \"b\"")).toEqual([
      ["'a'", "string"],
      ['"b"', "string"],
    ]);
    expect(sig('f"abc"')).toEqual([['f"abc"', "string"]]);
  });

  it("carries a triple-quoted string across lines, so its body is not lexed as code", () => {
    const code = '"""one\ntwo"""';
    const body = sig(code)
      .filter(([, token]) => token === "string")
      .map(([text]) => text)
      .join("\n");
    expect(body).toBe('"""one\ntwo"""');
    expect(sig('"""def\nclass"""').some(([, token]) => token === "keyword")).toBe(false);
  });

  it("emits # comments to the end of the line", () => {
    expect(sig("# top\n42")).toEqual([
      ["# top", "comment"],
      ["42", "number"],
    ]);
  });

  it("emits hex, digit separator, exponent and imaginary numbers", () => {
    expect(sig("0x1f 1_000 1e-3 3j")).toEqual([
      ["0x1f", "number"],
      ["1_000", "number"],
      ["1e-3", "number"],
      ["3j", "number"],
    ]);
  });

  it("emits a def name as function and a class name as title", () => {
    expect(sig("def run():\n    pass")).toEqual([
      ["def", "keyword"],
      ["run", "function"],
      ["pass", "keyword"],
    ]);
    expect(sig("class Foo:\n    pass")).toEqual([
      ["class", "keyword"],
      ["Foo", "title"],
      ["pass", "keyword"],
    ]);
  });

  it("emits a decorator as meta", () => {
    const deco = sig("@cache\ndef f():\n    pass").filter(([text]) => text.includes("cache"));
    expect(deco.length).toBeGreaterThan(0);
    expect(deco.every(([, token]) => token === "meta")).toBe(true);
  });
});
