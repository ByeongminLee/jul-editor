import { describe, expect, it } from "vitest";
import { LiveTokenizer } from "../live-tokenizer.js";
import type { LineLexer } from "../runtime/lexer.js";
import { cssLexer } from "./css.js";
import { javascriptLexer } from "./javascript.js";
import { markdownLexer } from "./markdown.js";

// Lexing time budgets for pathological single lines. Limits are generous so the tests are not
// flaky on slow CI runners, but a quadratic scan on these inputs exceeds them by a wide margin.
function timeLex<S extends string | number>(lexer: LineLexer<S>, code: string): number {
  const start = performance.now();
  new LiveTokenizer(lexer).update(code);
  return performance.now() - start;
}

describe("lexer performance on pathological lines", () => {
  // Regression D1: a regex-literal scan that runs to end of line for every "/" was quadratic.
  it("lexes a 120 KB line of \"(/[\" under 200 ms", () => {
    timeLex(javascriptLexer, "(/[".repeat(1000)); // warm up
    const ms = timeLex(javascriptLexer, "(/[".repeat(40000));
    expect(ms).toBeLessThan(200);
  });

  // Regression D2: each "[" re-scanned the rest of the line for a closing "]".
  it("lexes a 40k-character line of \"[\" under 100 ms", () => {
    timeLex(markdownLexer, "[".repeat(1000)); // warm up
    const ms = timeLex(markdownLexer, "[".repeat(40000));
    expect(ms).toBeLessThan(100);
  });

  // Each hyphen re-scanned the rest of the run for an identifier.
  it("lexes a 40k-character line of \"-\" under 100 ms", () => {
    timeLex(cssLexer, "-".repeat(1000)); // warm up
    const ms = timeLex(cssLexer, "-".repeat(40000));
    expect(ms).toBeLessThan(100);
  });

  // Each backtick run without a partner re-scanned the rest of the line for one.
  it("lexes a 640k-character line of ever longer backtick runs under 100 ms", () => {
    const runs = (count: number): string => Array.from({ length: count }, (_, i) => "`".repeat(i + 1)).join(" ");
    timeLex(markdownLexer, `x ${runs(50)}`); // warm up
    const ms = timeLex(markdownLexer, `x ${runs(1130)}`);
    expect(ms).toBeLessThan(100);
  });
});
