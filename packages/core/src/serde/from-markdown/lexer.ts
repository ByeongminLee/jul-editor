import type { Registry } from "../../model/schema.js";
import { Marked, marked } from "marked";
import type { Token, TokenizerExtension } from "marked";

/** Builds a marked lexer scoped to `registry`'s own custom mark parse rules
 * -- a dedicated `Marked` instance, not the
 * shared default singleton, so one registry's custom marks (e.g. a
 * `==highlight==`) never leak into a call made with a different registry.
 * No custom marks at all: reuses the shared default instance untouched
 * (`marked.use()` is never called globally by this file). The returned
 * `lexer` takes no options -- `gfm` is already baked into each branch at
 * construction time; passing a call-time options object to a `Marked`
 * instance's own `.lexer()` was found (empirically) to silently drop that
 * instance's `.use()`-registered extensions instead of merging with them. */
export function lexerFor(registry: Registry): { lexer(src: string): Token[] } {
  const extensions: TokenizerExtension[] = [];
  for (const [type, spec] of registry.marks) {
    const parse = spec.markdown?.parse;
    if (!parse) continue;
    // marked already ends a text run at '<'. For other delimiters the search ends at '<' or '[' too, so a long
    // run of those is not rescanned to its end each time. Never at a backtick or '*': marked reads those as runs.
    const start = parse.start.startsWith("<") ? undefined
      : new RegExp("[<\\[]|" + parse.start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    extensions.push({
      name: type,
      level: "inline",
      start: start ? (src) => src.search(start) : undefined,
      tokenizer(src) {
        const match = parse.tokenizer.exec(src);
        if (!match) return undefined;
        // highlight's tokenizer has TWO alternative forms
        // (native "==...==" and the "<mark>...</mark>" HTML fallback, see
        // builtins-serde.ts) in one RegExp -- whichever branch matched fills
        // its own capture group, the other stays undefined.
        const inner = match[1] ?? match[2] ?? "";
        return { type, raw: match[0], text: inner, tokens: this.lexer.inlineTokens(inner) };
      },
    });
  }
  if (extensions.length === 0) return { lexer: (src) => marked.lexer(src, { gfm: true }) };
  const instance = new Marked({ gfm: true }).use({ extensions });
  return { lexer: (src) => instance.lexer(src) };
}
