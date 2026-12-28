import { describe, expect, it } from "vitest";
import { sqlLexer } from "./sql.js";
import { tok, withoutPunct } from "./test-helpers.js";

const sig = (code: string) => withoutPunct(tok(sqlLexer, code));

const KEYWORDS = ["SELECT", "FROM", "WHERE", "JOIN", "INSERT", "UPDATE", "DELETE", "CREATE", "TABLE", "AND", "OR", "NOT"];

describe("sqlLexer", () => {
  it("emits keywords case-insensitively", () => {
    for (const kw of KEYWORDS) {
      expect(sig(kw)).toEqual([[kw, "keyword"]]);
      expect(sig(kw.toLowerCase())).toEqual([[kw.toLowerCase(), "keyword"]]);
    }
    expect(sig("Select")).toEqual([["Select", "keyword"]]);
  });

  it("emits NULL as literal, not keyword, in any case", () => {
    expect(sig("NULL null")).toEqual([
      ["NULL", "literal"],
      ["null", "literal"],
    ]);
  });

  it("emits single quoted strings and treats a doubled quote as an escape", () => {
    expect(sig("'it''s'")).toEqual([["'it''s'", "string"]]);
  });

  it("emits -- line comments", () => {
    expect(sig("-- hi\nSELECT 1")).toEqual([
      ["-- hi", "comment"],
      ["SELECT", "keyword"],
      ["1", "number"],
    ]);
  });

  it("carries a block comment across lines", () => {
    const code = "/* a\nb */ SELECT";
    const comment = sig(code)
      .filter(([, token]) => token === "comment")
      .map(([text]) => text)
      .join("\n");
    expect(comment).toBe("/* a\nb */");
    expect(sig(code)).toContainEqual(["SELECT", "keyword"]);
  });

  it("emits integer and decimal numbers", () => {
    expect(sig("SELECT 10, 2.5")).toEqual([
      ["SELECT", "keyword"],
      ["10", "number"],
      ["2.5", "number"],
    ]);
  });

  it("emits a function name before ( as function", () => {
    expect(sig("SELECT COUNT(1)")).toEqual([
      ["SELECT", "keyword"],
      ["COUNT", "function"],
      ["1", "number"],
    ]);
  });
});
