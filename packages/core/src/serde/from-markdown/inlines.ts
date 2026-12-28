import { newId } from "../../model/id.js";
import type { Registry } from "../../model/schema.js";
import type { Inline, Mark } from "../../model/types.js";
import { sanitizeUrl } from "../../model/url.js";
import type { LossyEntry } from "../types.js";
import type { Token, Tokens } from "marked";

export function inlineTokensToInlines(tokens: Token[], marks: Mark[], registry: Registry, lossy: LossyEntry[]): Inline[] {
  const out: Inline[] = [];
  for (const t of tokens) {
    // a custom mark's own parse extension (lexerFor above) emits a
    // token whose `type` is exactly that mark's registry type name -- check
    // BEFORE the switch (its cases are compile-time literals, so a
    // registry-driven type can't be one of them) so it wraps its inner
    // tokens in that mark instead of falling into the generic passthrough.
    const markSpec = registry.marks.get(t.type);
    if (markSpec?.markdown?.parse) {
      const generic = t as Tokens.Generic;
      out.push(...inlineTokensToInlines(generic.tokens ?? [], [...marks, { type: t.type }], registry, lossy));
      continue;
    }
    switch (t.type) {
      case "text":
      case "escape": {
        const text = (t as Tokens.Text | Tokens.Escape).text;
        out.push(marks.length ? { type: "text", text, marks: [...marks] } : { type: "text", text });
        break;
      }
      case "strong":
        out.push(...inlineTokensToInlines((t as Tokens.Strong).tokens, [...marks, { type: "bold" }], registry, lossy));
        break;
      case "em":
        out.push(...inlineTokensToInlines((t as Tokens.Em).tokens, [...marks, { type: "italic" }], registry, lossy));
        break;
      case "del":
        out.push(...inlineTokensToInlines((t as Tokens.Del).tokens, [...marks, { type: "strike" }], registry, lossy));
        break;
      case "codespan": {
        const text = (t as Tokens.Codespan).text;
        out.push({ type: "text", text, marks: [...marks, { type: "code" }] });
        break;
      }
      case "link": {
        const tk = t as Tokens.Link;
        const text = plainText(tk.tokens ?? []);
        const fromLink = fromMarkdownLinkInline(tk.href, text, registry);
        if (fromLink) {
          out.push(fromLink);
          break;
        }
        const safe = sanitizeUrl(tk.href, "link");
        if (safe === null) {
          out.push(...inlineTokensToInlines(tk.tokens ?? [], marks, registry, lossy));
        } else {
          out.push(...inlineTokensToInlines(tk.tokens ?? [], [...marks, { type: "link", attrs: { href: safe } }], registry, lossy));
        }
        break;
      }
      case "image": {
        // Inline (non-standalone) image -- our model only has block-level
        // images. Fall back to the alt text; the standalone case (a
        // paragraph consisting solely of one image) is intercepted earlier.
        out.push({ type: "text", text: (t as Tokens.Image).text ?? "" });
        break;
      }
      case "br":
        out.push({ type: "text", text: "\n" });
        break;
      case "html": {
        const tk = t as Tokens.Tag;
        // a literal `<br>` is our own (and GFM table cells'/
        // Notion's/etc) spelling of an inline hard break where a raw "\n"
        // can't be used (e.g. inside a heading, a single ATX line) --
        // recognized losslessly instead of falling into the generic
        // degrade-to-text-and-report-lossy path below.
        if (/^<br\s*\/?>$/i.test(tk.text)) {
          out.push(marks.length ? { type: "text", text: "\n", marks: [...marks] } : { type: "text", text: "\n" });
          break;
        }
        lossy.push({ blockId: newId(), type: "html", reason: "raw-html" });
        out.push({ type: "text", text: tk.text });
        break;
      }
      default: {
        const generic = t as Tokens.Generic;
        if (Array.isArray(generic.tokens)) {
          out.push(...inlineTokensToInlines(generic.tokens, marks, registry, lossy));
        } else if (typeof generic.text === "string") {
          out.push(marks.length ? { type: "text", text: generic.text, marks: [...marks] } : { type: "text", text: generic.text });
        }
      }
    }
  }
  return out;
}

// A markdown link becomes a custom inline (mention, hashtag, ...) when some
// registered InlineSpec's fromMarkdownLink recognizes the href -- checked
// before falling back to a plain link mark.
function fromMarkdownLinkInline(href: string, text: string, registry: Registry): Inline | null {
  for (const spec of registry.inlines.values()) {
    if (spec.fromMarkdownLink) {
      const inline = spec.fromMarkdownLink(href, text);
      if (inline) return inline;
    }
  }
  return null;
}

export function plainText(tokens: Token[]): string {
  let out = "";
  for (const t of tokens) {
    if (t.type === "text" || t.type === "escape" || t.type === "codespan") out += (t as Tokens.Text | Tokens.Escape | Tokens.Codespan).text;
    else if ("tokens" in t && Array.isArray((t as Tokens.Generic).tokens)) out += plainText((t as Tokens.Generic).tokens!);
  }
  return out;
}
