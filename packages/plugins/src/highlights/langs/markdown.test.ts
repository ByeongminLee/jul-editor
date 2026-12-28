import { describe, expect, it } from "vitest";
import { markdownLexer } from "./markdown.js";
import { tok, withoutPunct } from "./test-helpers.js";

const sig = (code: string) => withoutPunct(tok(markdownLexer, code));

describe("markdownLexer", () => {
  it("emits ATX heading text as title", () => {
    const titles = (code: string) =>
      sig(code)
        .filter(([, token]) => token === "title")
        .map(([text]) => text.trim());
    expect(titles("# Title")).toEqual(["Title"]);
    expect(titles("## Sub heading")).toEqual(["Sub heading"]);
  });

  it("emits bold and emphasis markers as keyword, leaving the span text unstyled", () => {
    expect(sig("**b**")).toEqual([
      ["**", "keyword"],
      ["**", "keyword"],
    ]);
    expect(sig("*em*")).toEqual([
      ["*", "keyword"],
      ["*", "keyword"],
    ]);
  });

  it("emits inline code as string", () => {
    const strings = sig("use `x` here")
      .filter(([, token]) => token === "string")
      .map(([text]) => text.replace(/`/g, ""));
    expect(strings).toEqual(["x"]);
  });

  it("emits fenced code lines as string and does not lex their content as markdown", () => {
    const code = "```js\nconst a = 1;\n```";
    expect(sig(code)).toContainEqual(["const a = 1;", "string"]);
    expect(sig(code).some(([, token]) => token === "keyword")).toBe(false);
  });

  it("returns to markdown lexing after the closing fence", () => {
    const code = "```\n*x*\n```\n**b**";
    const keywords = sig(code)
      .filter(([, token]) => token === "keyword")
      .map(([text]) => text);
    expect(keywords).toEqual(["**", "**"]);
  });

  it("emits the url of an inline link as string", () => {
    expect(sig("[docs](https://x.y/z)")).toContainEqual(["https://x.y/z", "string"]);
  });

  it("emits a block quote marker as comment", () => {
    expect(sig("> quoted")).toContainEqual([">", "comment"]);
  });
});
