// HTML -> Doc. Browser-only (or jsdom-injected): needs a DOMParser to build
// an inert document (scripts never execute) which is then walked into the
// model and NEVER inserted into a live DOM. Security boundary: attributes are dropped
// wholesale except href/src (through sanitizeUrl) and a small read-only
// allowlist (checkbox state, `class="language-x"`, data-mention/kind/id,
// data-jul-editor-type/props/block/children).
//
// Whitelist dispatch mirrors to-html.ts's own output shape (data-jul-editor-type
// tags, the free-nesting `data-jul-editor-block`/`data-jul-editor-children` wrapper,
// the void-figure `data-jul-editor-props` convention) so pasting our own toHTML
// output round-trips, while still accepting arbitrary third-party markup
// (Google Docs/Word/Notion/GitHub) via the plain tag-name whitelist.

import { normalizeDoc } from "../model/canonical.js";
import { ensureUniqueIds } from "../model/id.js";
import { CURRENT_VERSION } from "../model/migrate.js";
import { coreRegistry } from "./builtins-serde.js";
import type { FromHTMLOptions, FromHTMLResult } from "./types.js";
import { convertBlockChildren } from "./from-html/blocks.js";
import { resolveParser } from "./from-html/context.js";
import type { Ctx } from "./from-html/context.js";

export { plainTextFromHTML } from "./from-html/context.js";

export function fromHTML(html: string, opts: FromHTMLOptions = {}): FromHTMLResult {
  const registry = opts.registry ?? coreRegistry;
  const parser = resolveParser(opts.parser);
  const parsed = parser.parseFromString(html, "text/html");
  const ctx: Ctx = { registry, lossy: [], pendingUploads: [] };
  const blocks = convertBlockChildren(Array.from(parsed.body.childNodes), ctx);
  const uniqued = ensureUniqueIds({ version: CURRENT_VERSION, blocks });
  const doc = normalizeDoc(uniqued, registry);
  return { doc, lossy: ctx.lossy, pendingUploads: ctx.pendingUploads };
}
