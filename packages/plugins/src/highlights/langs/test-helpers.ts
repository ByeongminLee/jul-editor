import { LiveTokenizer } from "../live-tokenizer.js";
import type { LineLexer } from "../runtime/lexer.js";

/** Runs a fresh LiveTokenizer over `code` and returns [text, token] pairs. */
export function tok<S extends string | number>(lexer: LineLexer<S>, code: string): [string, string][] {
  return new LiveTokenizer(lexer).update(code).ranges.map((r) => [code.slice(r.from, r.to), r.token]);
}

/** Punctuation is optional for a lexer to emit, so goldens drop it before comparing. */
export function withoutPunct(pairs: [string, string][]): [string, string][] {
  return pairs.filter(([, token]) => token !== "punctuation");
}

/** Seeded PRNG (mulberry32) so property tests are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
