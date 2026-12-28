import { describe, expect, it } from "vitest";
import { jsonLexer } from "./json.js";
import { tok, withoutPunct } from "./test-helpers.js";

const sig = (code: string) => withoutPunct(tok(jsonLexer, code));

describe("jsonLexer", () => {
  it("emits object keys as attr (quotes included) and string values as string", () => {
    expect(sig('{"name": "x", "tags": ["a"]}')).toEqual([
      ['"name"', "attr"],
      ['"x"', "string"],
      ['"tags"', "attr"],
      ['"a"', "string"],
    ]);
  });

  it("emits numbers including exponent form", () => {
    // The sign may or may not be part of the number token; only the number is pinned.
    const nums = sig("[-1.5e3, 0, 42]")
      .filter(([, token]) => token === "number")
      .map(([text]) => text);
    expect(nums).toHaveLength(3);
    expect(nums[0]).toMatch(/^-?1\.5e3$/);
    expect(nums.slice(1)).toEqual(["0", "42"]);
  });

  it("emits true, false and null as literal", () => {
    expect(sig("[true, false, null]")).toEqual([
      ["true", "literal"],
      ["false", "literal"],
      ["null", "literal"],
    ]);
  });

  it("emits line and block comments", () => {
    expect(sig('// note\n{"a": 1} /* tail */')).toEqual([
      ["// note", "comment"],
      ['"a"', "attr"],
      ["1", "number"],
      ["/* tail */", "comment"],
    ]);
  });

  it("carries a block comment across lines", () => {
    const code = "/* one\ntwo */ [1]";
    const comment = sig(code)
      .filter(([, token]) => token === "comment")
      .map(([text]) => text)
      .join("\n");
    expect(comment).toBe("/* one\ntwo */");
    expect(sig(code)).toContainEqual(["1", "number"]);
  });
});
