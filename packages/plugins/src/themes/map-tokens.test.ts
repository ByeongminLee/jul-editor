import { HIGHLIGHT_TOKENS } from "@jul-editor/core";
import { describe, expect, it } from "vitest";
import { syntaxToJulTokens } from "./map-tokens.js";
import type { JulThemeRoles } from "./roles.js";

// Distinct value per syntax key so every mapping edge is observable.
const syntax: JulThemeRoles["syntax"] = {
  comment: "#000001",
  string: "#000002",
  number: "#000003",
  keyword: "#000004",
  func: "#000005",
  type: "#000006",
  variable: "#000007",
  punctuation: "#000008",
  constant: "#000009",
  attribute: "#00000a",
  decorator: "#00000b",
  tag: "#00000c",
};

describe("syntaxToJulTokens", () => {
  it("returns exactly the HIGHLIGHT_TOKENS keys (13)", () => {
    expect(HIGHLIGHT_TOKENS).toHaveLength(13);
    expect(Object.keys(syntaxToJulTokens(syntax)).sort()).toEqual([...HIGHLIGHT_TOKENS].sort());
  });

  it("maps each token to its syntax role", () => {
    expect(syntaxToJulTokens(syntax)).toEqual({
      keyword: syntax.keyword,
      string: syntax.string,
      comment: syntax.comment,
      number: syntax.number,
      title: syntax.func,
      function: syntax.func,
      attr: syntax.attribute,
      built_in: syntax.constant,
      type: syntax.type,
      literal: syntax.constant,
      meta: syntax.decorator,
      variable: syntax.variable,
      punctuation: syntax.punctuation,
    });
  });

  it("title and function share syntax.func, built_in and literal share syntax.constant", () => {
    const mapped = syntaxToJulTokens(syntax);
    expect(mapped.title).toBe(mapped.function);
    expect(mapped.built_in).toBe(mapped.literal);
  });

  it("does not emit a color for the tag role (no highlight token)", () => {
    expect(Object.values(syntaxToJulTokens(syntax))).not.toContain(syntax.tag);
  });
});
