import { newId } from "../../model/id.js";
import type { Registry } from "../../model/schema.js";
import type { Inline, Mark } from "../../model/types.js";
import { sanitizeUrl } from "../../model/url.js";
import { DROP_TAGS, collapseWs, isElementNode, isTextNode } from "./context.js";
import type { Ctx } from "./context.js";
import { computeBold, computeItalic, computeSubscript, computeSuperscript, computeUnderline, sanitizeColorToken, styleItalic, styleVerticalAlign, styleWeight } from "./inline-style.js";

// ---- inline-level -------------------------------------------------------------
function tryMentionFromAnchor(el: Element, text: string, registry: Registry): Inline | null {
  if (el.hasAttribute("data-mention")) {
    const kind = el.getAttribute("data-kind") ?? "";
    const id = el.getAttribute("data-id") ?? "";
    return { type: "mention", attrs: { kind, id, label: text.replace(kind === "tag" ? /^#/ : /^@/, "") } };
  }
  const href = el.getAttribute("href") ?? "";
  if (!/^jul-editor:/i.test(href)) return null;
  for (const spec of registry.inlines.values()) {
    if (spec.fromMarkdownLink) {
      const inline = spec.fromMarkdownLink(href, text);
      if (inline) return inline;
    }
  }
  return null;
}

export function convertInlineChildren(nodes: ChildNode[], marks: Mark[], ctx: Ctx): Inline[] {
  const out: Inline[] = [];
  for (const n of nodes) out.push(...convertOneInlineNode(n, marks, ctx));
  return out;
}

function textInline(text: string, marks: Mark[]): Inline {
  return marks.length ? { type: "text", text, marks: [...marks] } : { type: "text", text };
}

function convertOneInlineNode(n: ChildNode, marks: Mark[], ctx: Ctx): Inline[] {
  if (isTextNode(n)) {
    const text = collapseWs(n.textContent ?? "");
    return text === "" ? [] : [textInline(text, marks)];
  }
  if (!isElementNode(n)) return []; // comment
  const el = n;
  const tag = el.tagName;

  if (DROP_TAGS.has(tag)) {
    ctx.lossy.push({ blockId: newId(), type: tag.toLowerCase(), reason: "dropped-element" });
    return [];
  }
  if (tag === "BR") return [textInline("\n", marks)];

  if (tag === "A") {
    const text = el.textContent ?? "";
    const mention = tryMentionFromAnchor(el, text, ctx.registry);
    if (mention) return [mention];
    const href = el.getAttribute("href") ?? "";
    const safe = sanitizeUrl(href, "link");
    const children = Array.from(el.childNodes);
    return safe === null ? convertInlineChildren(children, marks, ctx) : convertInlineChildren(children, [...marks, { type: "link", attrs: { href: safe } }], ctx);
  }

  if (tag === "IMG") {
    // Inline (non-standalone) image: our model only has block-level images
    // (the standalone "paragraph = one image" case is intercepted in
    // convertOneBlockNode) -- fall back to alt text, mirroring fromMarkdown.
    const alt = el.getAttribute("alt") ?? "";
    return alt ? [textInline(alt, marks)] : [];
  }

  if (tag === "CODE") {
    const text = el.textContent ?? "";
    return text ? [textInline(text, [...marks, { type: "code" }])] : [];
  }

  let nextMarks = marks;
  if (computeBold(tag, styleWeight(el))) nextMarks = [...nextMarks, { type: "bold" }];
  if (computeItalic(tag, styleItalic(el))) nextMarks = [...nextMarks, { type: "italic" }];
  if (tag === "S" || tag === "DEL" || tag === "STRIKE") nextMarks = [...nextMarks, { type: "strike" }];
  // underline/sub/sup are checked here (tag name OR the Google-
  // Docs-style inline-style spelling) instead of the generic tag-only loop
  // below, so each is recognized exactly once either way.
  const va = styleVerticalAlign(el);
  if (computeUnderline(tag, el)) nextMarks = [...nextMarks, { type: "underline" }];
  if (computeSubscript(tag, va)) nextMarks = [...nextMarks, { type: "subscript" }];
  if (computeSuperscript(tag, va)) nextMarks = [...nextMarks, { type: "superscript" }];
  // a custom mark's MarkSpec.html.tag (e.g. highlight's <mark>)
  // was write-only -- toHTML emitted it but fromHTML had no reverse lookup,
  // so pasting our own output back lost the mark. bold/italic/strike/code
  // are excluded (already handled above, with style-attribute nuance code
  // doesn't have).
  // textColor's tag is a bare <span> -- far too generic a wrapper
  // (Word/Google Docs/every framework use it for countless other reasons) to
  // treat as a mark just by tag name the way bold/italic/highlight's own
  // more semantic tags can. Only recognized when it actually carries OUR OWN
  // color-token attribute (i.e. pasting our own toHTML output back).
  if (tag === "SPAN") {
    const color = sanitizeColorToken(el.getAttribute("data-jul-editor-color"));
    if (color) nextMarks = [...nextMarks, { type: "textColor", attrs: { color } }];
  }
  for (const [type, spec] of ctx.registry.marks) {
    if (
      type === "bold" ||
      type === "italic" ||
      type === "strike" ||
      type === "code" ||
      type === "link" ||
      type === "textColor" ||
      type === "underline" ||
      type === "subscript" ||
      type === "superscript"
    ) {
      continue;
    }
    if (spec.html?.tag.toUpperCase() === tag) {
      if (spec.html.parse) {
        const parsed = spec.html.parse(el);
        if (parsed) nextMarks = [...nextMarks, parsed];
        continue;
      }
      // highlight carries a color TOKEN as a data attribute (our own
      // toHTML output, see builtins-serde.ts) when non-default -- read it
      // back so a paste of our own markup round-trips the color too, not
      // just the mark type; a bare <mark> with no such attribute is still a
      // legitimate (default-color) highlight, unlike <span>'s no-signal case.
      const color = type === "highlight" ? sanitizeColorToken(el.getAttribute("data-jul-editor-highlight")) : undefined;
      nextMarks = [...nextMarks, color ? { type, attrs: { color } } : { type }];
    }
  }

  return convertInlineChildren(Array.from(el.childNodes), nextMarks, ctx);
}
