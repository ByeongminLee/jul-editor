import type { LineLexer } from "../runtime/lexer.js";
import { bashLexer } from "./bash.js";
import { cssLexer } from "./css.js";
import { javascriptLexer, jsxLexer } from "./javascript.js";
import { htmlLexer } from "./html.js";
import { jsonLexer } from "./json.js";
import { markdownLexer } from "./markdown.js";
import { pythonLexer } from "./python.js";
import { sqlLexer } from "./sql.js";
import { yamlLexer } from "./yaml.js";
import { tsxLexer, typescriptLexer } from "./typescript.js";

const LEXERS = new Map<string, LineLexer<string | number>>([
  ["js", javascriptLexer],
  ["javascript", javascriptLexer],
  ["mjs", javascriptLexer],
  ["cjs", javascriptLexer],
  ["jsx", jsxLexer],
  ["ts", typescriptLexer],
  ["typescript", typescriptLexer],
  ["mts", typescriptLexer],
  ["cts", typescriptLexer],
  ["tsx", tsxLexer],
  ["json", jsonLexer],
  ["jsonc", jsonLexer],
  ["css", cssLexer],
  ["py", pythonLexer],
  ["python", pythonLexer],
  ["sql", sqlLexer],
  ["sh", bashLexer],
  ["bash", bashLexer],
  ["shell", bashLexer],
  ["zsh", bashLexer],
  ["html", htmlLexer],
  ["htm", htmlLexer],
  ["yaml", yamlLexer],
  ["yml", yamlLexer],
  ["markdown", markdownLexer],
  ["md", markdownLexer],
]);

/** Returns the line lexer for a language name (case-insensitive), or null when none exists. */
export function getLexer(language: string): LineLexer<string | number> | null {
  return LEXERS.get(language.toLowerCase()) ?? null;
}
