// Markdown -> Doc. DOM-free (must run in plain node / Cloudflare Workers).
// Parses with marked.lexer only -- never marked's HTML renderer.
// Registry-driven for the two truly-extensible seams: a fenced code
// block's language tag (BlockSpec.fromMarkdown.fence/.parse, e.g. mermaid /
// jul-editor-chart / a custom callout) and a markdown link's href
// (InlineSpec.fromMarkdownLink, e.g. mention's `jul-editor:` links, a custom
// hashtag). Native CommonMark/GFM block shapes (paragraph/heading/list/
// blockquote/table/hr) aren't fence-dispatched and stay a direct token walk
// here -- there's no "custom nesting syntax" seam to hook, only fenced code
// and links have one.

import { normalizeDoc } from "../model/canonical.js";
import { ensureUniqueIds, newId } from "../model/id.js";
import { CURRENT_VERSION } from "../model/migrate.js";
import type { Block } from "../model/types.js";
import { sanitizeImageSource } from "../model/url.js";
import { coreRegistry } from "./builtins-serde.js";
import type { FromMarkdownOptions, FromMarkdownResult, LossyEntry } from "./types.js";
import { convertBlockTokens } from "./from-markdown/blocks.js";
import { capHostileInput } from "./from-markdown/hostile-input.js";
import { lexerFor } from "./from-markdown/lexer.js";

export function fromMarkdown(md: string, opts: FromMarkdownOptions = {}): FromMarkdownResult {
  const registry = opts.registry ?? coreRegistry;
  const lossy: LossyEntry[] = [];
  // Marked's block lexer can overflow its stack on large inline data URLs. Keep those bytes
  // out of the lexer and restore them everywhere, including literal code and ordinary text.
  const embedded = new Map<string, string>();
  const masked = md.replace(/data:image\/(?:png|jpeg|gif|webp|bmp);base64,[A-Za-z0-9+/=]+/gi, (src) => {
    if (!sanitizeImageSource(src)) return src;
    let key: string;
    do { key = `jul-editor-image-${newId()}`; } while (md.includes(key));
    embedded.set(key, src);
    return key;
  });
  const safe = capHostileInput(masked, lossy);
  const tokens = lexerFor(registry).lexer(safe);
  const blocks = convertBlockTokens(tokens, registry, lossy);
  const restore = (value: unknown): unknown => {
    if (typeof value === "string") {
      return value.replace(/jul-editor-image-[A-Za-z0-9]{10}/g, (key) => embedded.get(key) ?? key);
    }
    if (Array.isArray(value)) return value.map(restore);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, restore(item)]));
    return value;
  };
  const uniqued = ensureUniqueIds({ version: CURRENT_VERSION, blocks: embedded.size ? restore(blocks) as Block[] : blocks });
  const doc = normalizeDoc(uniqued, registry);
  return { doc, lossy };
}
