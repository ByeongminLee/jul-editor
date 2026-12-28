import { describe, expect, it } from "vitest";
import { yamlLexer } from "./yaml.js";
import { tok, withoutPunct } from "./test-helpers.js";

const sig = (code: string) => withoutPunct(tok(yamlLexer, code));

describe("yamlLexer", () => {
  it("emits keys as attr and quoted scalars as string", () => {
    expect(sig('name: "x"')).toEqual([
      ["name", "attr"],
      ['"x"', "string"],
    ]);
  });

  it("emits numbers", () => {
    expect(sig("port: 8080")).toEqual([
      ["port", "attr"],
      ["8080", "number"],
    ]);
  });

  it("emits true, false and null as literal", () => {
    expect(sig("a: true\nb: false\nc: null")).toEqual([
      ["a", "attr"],
      ["true", "literal"],
      ["b", "attr"],
      ["false", "literal"],
      ["c", "attr"],
      ["null", "literal"],
    ]);
  });

  it("emits # comments", () => {
    expect(sig("# note\na: 1")).toEqual([
      ["# note", "comment"],
      ["a", "attr"],
      ["1", "number"],
    ]);
  });

  it("emits anchors and aliases as variable", () => {
    expect(sig("base: &a 1\nref: *a")).toEqual([
      ["base", "attr"],
      ["&a", "variable"],
      ["1", "number"],
      ["ref", "attr"],
      ["*a", "variable"],
    ]);
  });

  it("emits the --- document marker as meta", () => {
    expect(sig("---\na: 1")).toContainEqual(["---", "meta"]);
  });

  it("emits the lines of a block scalar as string, without lexing them as keys", () => {
    const code = "text: |\n  one: two\n  # three\nflag: true";
    const strings = sig(code)
      .filter(([, token]) => token === "string")
      .map(([text]) => text)
      .join("\n");
    expect(strings).toContain("one: two");
    expect(strings).toContain("# three");
    expect(sig(code).some(([text, token]) => text === "one" && token === "attr")).toBe(false);
    expect(sig(code).some(([, token]) => token === "comment")).toBe(false);
    expect(sig(code)).toContainEqual(["flag", "attr"]);
  });

  it("ends plain scalars at commas and brackets inside flow collections", () => {
    expect(sig("x: [true, 123, false]")).toEqual([["x", "attr"], ["true", "literal"], ["123", "number"], ["false", "literal"]]);
    expect(sig("x: {a: 1, b: [no way, 2]}\ny: a, b]")).toEqual([
      ["x", "attr"], ["a", "attr"], ["1", "number"], ["b", "attr"], ["no way", "string"], ["2", "number"],
      ["y", "attr"], ["a, b]", "string"],
    ]);
  });

  it("carries an open flow collection to the next line", () => {
    expect(sig("x: [\n  true, 1\n]\ny: a, b")).toEqual([["x", "attr"], ["true", "literal"], ["1", "number"], ["y", "attr"], ["a, b", "string"]]);
  });
});
