import { describe, expect, it } from "vitest";
import { htmlLexer } from "./html.js";
import { tok, withoutPunct } from "./test-helpers.js";

const sig = (code: string) => withoutPunct(tok(htmlLexer, code));

describe("htmlLexer", () => {
  it("emits tag names as title, including closing tags", () => {
    expect(sig("<div></div>")).toEqual([
      ["div", "title"],
      ["div", "title"],
    ]);
  });

  it("emits attribute names as attr and quoted attribute values as string", () => {
    expect(sig('<a href="/x" target="_blank">t</a>')).toEqual([
      ["a", "title"],
      ["href", "attr"],
      ['"/x"', "string"],
      ["target", "attr"],
      ['"_blank"', "string"],
      ["a", "title"],
    ]);
  });

  it("accepts single quoted attribute values", () => {
    expect(sig("<p title='x'>")).toEqual([
      ["p", "title"],
      ["title", "attr"],
      ["'x'", "string"],
    ]);
  });

  it("carries a comment across lines", () => {
    const code = "<!-- one\ntwo --><p>";
    const comment = sig(code)
      .filter(([, token]) => token === "comment")
      .map(([text]) => text)
      .join("\n");
    expect(comment).toBe("<!-- one\ntwo -->");
    expect(sig(code)).toContainEqual(["p", "title"]);
  });

  it("emits the DOCTYPE declaration as meta", () => {
    const code = "<!DOCTYPE html>\n<p>";
    const meta = sig(code)
      .filter(([, token]) => token === "meta")
      .map(([text]) => text)
      .join("");
    expect(meta).toContain("DOCTYPE");
    expect(sig(code)).toContainEqual(["p", "title"]);
  });

  it("emits character entities as literal", () => {
    expect(sig("a &amp; b")).toEqual([["&amp;", "literal"]]);
  });
});
