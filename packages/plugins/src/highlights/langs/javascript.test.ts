import { describe, expect, it } from "vitest";
import { javascriptLexer, jsxLexer } from "./javascript.js";
import { tok, withoutPunct } from "./test-helpers.js";

const sig = (code: string) => withoutPunct(tok(javascriptLexer, code));
const jsx = (code: string) => withoutPunct(tok(jsxLexer, code));

describe("javascriptLexer", () => {
  it("emits keywords", () => {
    expect(sig("const x = 1;")).toEqual([
      ["const", "keyword"],
      ["1", "number"],
    ]);
    expect(sig("async function run() { await go(); if (ok) return 1; }")).toEqual([
      ["async", "keyword"],
      ["function", "keyword"],
      ["run", "function"],
      ["await", "keyword"],
      ["go", "function"],
      ["if", "keyword"],
      ["return", "keyword"],
      ["1", "number"],
    ]);
  });

  it("emits single and double quoted strings, honoring escapes", () => {
    expect(sig("'a' + \"b\\\"c\"")).toEqual([
      ["'a'", "string"],
      ['"b\\"c"', "string"],
    ]);
  });

  it("lexes template interpolations, with inner tokens lexed normally", () => {
    const t = sig('`x${a + "y"}z`');
    expect(t).toContainEqual(['"y"', "string"]);
    expect(t.some(([text]) => text.includes("`"))).toBe(true);
    expect(t.filter(([text]) => text.includes("`")).every(([, token]) => token === "string")).toBe(true);
  });

  it("carries a template literal across lines, so its body is not lexed as code", () => {
    const t = sig("const s = `one\ntwo // not a comment`;");
    const body = t
      .filter(([, token]) => token === "string")
      .map(([text]) => text)
      .join("\n");
    expect(body).toBe("`one\ntwo // not a comment`");
    expect(t.some(([, token]) => token === "comment")).toBe(false);
  });

  it("treats / after = as a regex literal and / after a value as division", () => {
    expect(sig("x = /a\\/b/g;")).toContainEqual(["/a\\/b/g", "string"]);
    const division = sig("y = a / b / c;");
    expect(division.filter(([text]) => text.includes("/")).every(([text]) => text === "/")).toBe(true);
  });

  it("emits numbers: hex, separators, bigint, exponent", () => {
    expect(sig("0xff 1_000 2n 1.5e-3")).toEqual([
      ["0xff", "number"],
      ["1_000", "number"],
      ["2n", "number"],
      ["1.5e-3", "number"],
    ]);
  });

  it("emits line and block comments", () => {
    expect(sig("// hi\n/* a */ x")).toEqual([
      ["// hi", "comment"],
      ["/* a */", "comment"],
    ]);
  });

  it("emits a function name before ( as function and a class name as title", () => {
    expect(sig("foo(1)")).toEqual([
      ["foo", "function"],
      ["1", "number"],
    ]);
    expect(sig("class Foo {}")).toEqual([
      ["class", "keyword"],
      ["Foo", "title"],
    ]);
  });

  it("emits true, false, null and undefined as literal", () => {
    expect(sig("[true, false, null, undefined]")).toEqual([
      ["true", "literal"],
      ["false", "literal"],
      ["null", "literal"],
      ["undefined", "literal"],
    ]);
  });
});

describe("jsxLexer", () => {
  it("emits tag names as title, attribute names as attr, attribute strings as string", () => {
    expect(jsx('<div className="x">{a}</div>')).toEqual([
      ["div", "title"],
      ["className", "attr"],
      ['"x"', "string"],
      ["div", "title"],
    ]);
  });
});
