import { describe, expect, it } from "vitest";
import { bashLexer } from "./bash.js";
import { cssLexer } from "./css.js";
import { htmlLexer } from "./html.js";
import { markdownLexer } from "./markdown.js";
import { pythonLexer } from "./python.js";
import { sqlLexer } from "./sql.js";
import { yamlLexer } from "./yaml.js";
import { javascriptLexer } from "./javascript.js";
import { jsonLexer } from "./json.js";
import { getLexer } from "./index.js";
import { tok, withoutPunct } from "./test-helpers.js";
import { typescriptLexer } from "./typescript.js";

describe("getLexer", () => {
  it("resolves JavaScript aliases", () => {
    for (const name of ["js", "javascript", "mjs", "cjs"]) {
      expect(getLexer(name)).toBe(javascriptLexer);
    }
  });

  it("resolves TypeScript aliases", () => {
    for (const name of ["ts", "typescript", "mts", "cts"]) {
      expect(getLexer(name)).toBe(typescriptLexer);
    }
  });

  it("resolves JSON and CSS", () => {
    expect(getLexer("json")).toBe(jsonLexer);
    expect(getLexer("jsonc")).toBe(jsonLexer);
    expect(getLexer("css")).toBe(cssLexer);
  });

  it("resolves jsx and tsx to lexers that understand JSX tags", () => {
    for (const name of ["jsx", "tsx"]) {
      const lexer = getLexer(name);
      expect(lexer).not.toBeNull();
      expect(withoutPunct(tok(lexer!, "<div>"))).toContainEqual(["div", "title"]);
    }
  });

  it("matches language names case-insensitively", () => {
    expect(getLexer("TS")).toBe(typescriptLexer);
    expect(getLexer("Json")).toBe(jsonLexer);
  });

  it("returns null for unknown or empty language names", () => {
    expect(getLexer("cobol")).toBeNull();
    expect(getLexer("brainfuck")).toBeNull();
    expect(getLexer("")).toBeNull();
  });

  it("resolves HTML aliases", () => {
    for (const name of ["html", "htm"]) {
      expect(getLexer(name)).toBe(htmlLexer);
    }
  });

  it("resolves Python aliases", () => {
    for (const name of ["py", "python"]) {
      expect(getLexer(name)).toBe(pythonLexer);
    }
  });

  it("resolves SQL", () => {
    expect(getLexer("sql")).toBe(sqlLexer);
  });

  it("resolves shell aliases to the bash lexer", () => {
    for (const name of ["sh", "bash", "shell", "zsh"]) {
      expect(getLexer(name)).toBe(bashLexer);
    }
  });

  it("resolves YAML aliases", () => {
    for (const name of ["yaml", "yml"]) {
      expect(getLexer(name)).toBe(yamlLexer);
    }
  });

  it("resolves Markdown aliases", () => {
    for (const name of ["md", "markdown"]) {
      expect(getLexer(name)).toBe(markdownLexer);
    }
  });
});
