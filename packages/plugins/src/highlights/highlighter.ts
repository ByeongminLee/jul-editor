import type { Highlighter } from "@jul-editor/core";
import { getLexer } from "./langs/index.js";
import type { LineLexer } from "./runtime/lexer.js";
import { LiveTokenizer } from "./live-tokenizer.js";

// Per-key cache entry. `language` is the resolved lexer (not the tag), so
// "ts" and "typescript" share one entry and a real lexer change resets it.
interface KeyEntry {
  language: LineLexer<string | number>;
  tokenizer: LiveTokenizer<string | number>;
}

/** jul-editor's built-in highlighter. Languages with a hand-written lexer are
 * tokenized here; anything else goes to `fallback` (or yields no ranges). */
export function createJulHighlighter(opts: { fallback?: Highlighter } = {}): Highlighter {
  const { fallback } = opts;
  const cache = new Map<string, KeyEntry>();

  return {
    highlight(code, language, key) {
      const name = language.toLowerCase();
      if (name === "" || name === "plaintext") return [];

      const lexer = getLexer(name);
      if (!lexer) return fallback ? fallback.highlight(code, language, key) : [];

      // Keyless calls are one-shot: nothing is kept between them.
      if (key === undefined) return new LiveTokenizer(lexer).update(code).ranges;

      let entry = cache.get(key);
      if (!entry || entry.language !== lexer) {
        entry = { language: lexer, tokenizer: new LiveTokenizer(lexer) };
        cache.set(key, entry);
      }
      return entry.tokenizer.update(code).ranges;
    },
    release(key) {
      cache.delete(key);
      fallback?.release?.(key);
    },
  };
}
