import { describe, expect, it } from "vitest";
import { cssLexer } from "./css.js";
import { tok, withoutPunct } from "./test-helpers.js";

const sig = (code: string) => withoutPunct(tok(cssLexer, code));

describe("cssLexer", () => {
  it("emits property names as attr, hex colors as literal, numbers with units as number, !important as keyword", () => {
    expect(sig("{ color: #fff; margin: 0 4px !important; }")).toEqual([
      ["color", "attr"],
      ["#fff", "literal"],
      ["margin", "attr"],
      ["0", "number"],
      ["4px", "number"],
      ["!important", "keyword"],
    ]);
  });

  it("emits selector parts as title or attr", () => {
    // Which of title/attr each selector part gets is left open by the design.
    const t = tok(cssLexer, ".btn:hover { }");
    expect(t.find(([text]) => text.includes("btn"))?.[1]).toMatch(/^(title|attr)$/);
    expect(t.find(([text]) => text.includes("hover"))?.[1]).toMatch(/^(title|attr)$/);
  });

  it("emits at-rules as keyword and media query sizes as number", () => {
    const code = "@media (max-width: 600px) {";
    expect(sig(code)).toContainEqual(["@media", "keyword"]);
    expect(sig(code)).toContainEqual(["600px", "number"]);
  });

  it("emits double and single quoted strings", () => {
    expect(sig("{ content: \"x;y\"; quotes: 'q'; }")).toEqual([
      ["content", "attr"],
      ['"x;y"', "string"],
      ["quotes", "attr"],
      ["'q'", "string"],
    ]);
  });

  it("emits single-line and multi-line comments", () => {
    expect(sig("/* top */ { }")).toEqual([["/* top */", "comment"]]);
    const comment = sig("/* a\nb */ { }")
      .filter(([, token]) => token === "comment")
      .map(([text]) => text)
      .join("\n");
    expect(comment).toBe("/* a\nb */");
  });
});
