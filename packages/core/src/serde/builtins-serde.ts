// Attaches the registry-driven serde hooks (toMarkdown/toHTML/toText/
// fromMarkdown on BlockSpec; toMarkdown/toHTML/toText/fromMarkdownLink on
// InlineSpec; markdown/html on MarkSpec) onto the SAME spec objects
// model/builtins.ts exports and constructs coreRegistry from.
//
// Why here and not in model/builtins.ts: model must stay DOM-free *and*
// serde-agnostic (it's imported by store/diff, which never need marked's
// escaping helpers or fence/link dispatch). Since defineBlock/defineInline/
// defineMark return the exact same object they're given, attaching hooks by
// mutation after the fact keeps @jul-editor/core's model entry point small while
// giving serde's registry-driven dispatch (to-markdown.ts, to-html.ts,
// to-text.ts, from-markdown.ts) real per-type behavior. Every serde entry
// point imports `coreRegistry` from *this* module (not model/builtins.ts
// directly) so the mutations below are guaranteed to have run first.
//
// A consumer adding a custom block/inline/mark does the same thing this file
// does: defineBlock({...}).toMarkdown = ... (or just pass the hooks directly
// into defineBlock's spec object) then createRegistry({blocks:[...coreBlocks, custom]}).
// See extensibility.test.ts.

import {
  bold,
  bulletListItem,
  chart,
  code,
  codeBlock,
  coreRegistry,
  dataTable,
  diagram,
  divider,
  fontFamily,
  fontSize,
  heading,
  highlight,
  italic,
  link,
  mention,
  orderedListItem,
  paragraph,
  quote,
  strike,
  subscript,
  superscript,
  textColor,
  todoListItem,
  underline,
} from "../model/builtins.js";
import { fontFamilyCss, sanitizeFontFamily, sanitizeFontSize } from "../model/font-style.js";
import { newId } from "../model/id.js";
import { EMPTY_MD_PLACEHOLDER } from "./escape.js";
import { defaultToText, fencedJson, pad, plainTextOf, voidFigureHtml } from "./builtins-serde/helpers.js";
import {
  chartToMarkdown,
  codeBlockToMarkdown,
  diagramToMarkdown,
  headingToMarkdown,
  quoteToMarkdown,
  renderListItemMd,
  todoListItemToMarkdown,
} from "./builtins-serde/markdown.js";
import { codeBlockToHtml, headingToHtml, quoteToHtml, renderListItemHtml, todoListItemToHtml } from "./builtins-serde/html.js";
import { mentionFromMarkdownLink, mentionToHtml, mentionToMarkdown, mentionToText } from "./builtins-serde/mention.js";

export { coreRegistry };

// ---- paragraph ---------------------------------------------------------------

// an empty paragraph must not silently vanish (it's between two
// other blocks, e.g. deliberate spacing) -- a bare empty line reads as
// nothing at all once joined with its neighbors, so it gets a zero-width
// placeholder instead, stripped back out by from-markdown.ts.
paragraph.toMarkdown = (block, ctx) => ctx.inlines(block.content) || EMPTY_MD_PLACEHOLDER;
paragraph.toHTML = (block, ctx) => `<p data-jul-editor-type="paragraph">${ctx.inlines(block.content)}</p>`;
paragraph.toText = defaultToText;

// ---- heading -------------------------------------------------------------------

heading.toMarkdown = headingToMarkdown;
heading.toHTML = headingToHtml;
heading.toText = defaultToText;

// ---- quote --------

quote.toMarkdown = quoteToMarkdown;
quote.toHTML = quoteToHtml;
quote.toText = defaultToText;

// ---- codeBlock -----------------------------------------------------------------

codeBlock.toMarkdown = codeBlockToMarkdown;
codeBlock.toHTML = codeBlockToHtml;
codeBlock.toText = (block, ctx) => {
  const p = pad(ctx);
  return plainTextOf(block.content)
    .split("\n")
    .map((l) => p + l)
    .join("\n");
};

// ---- divider ---------------------------------------------------------------------

divider.toMarkdown = () => "---";
divider.toHTML = () => `<hr data-jul-editor-type="divider">`;
divider.toText = (_block, ctx) => pad(ctx) + "---";

// ---- image / embed -------------------------------------------------------------------
// moved to serde/media-serde.ts (this file's own header comment
// explains why -- image+embed serde hooks are a separate
// carve-out of this otherwise-shared file). media-serde.ts is
// pulled in via the side-effecting import at the bottom of this file.

// ---- list items ----------------------------------------------------------------------

bulletListItem.toMarkdown = (block, ctx) => renderListItemMd(block, ctx, "- ");
bulletListItem.toHTML = (block, ctx) => renderListItemHtml(block, ctx, "");
bulletListItem.toText = defaultToText;

orderedListItem.toMarkdown = (block, ctx) => renderListItemMd(block, ctx, `${ctx.orderedIndex}. `);
orderedListItem.toHTML = (block, ctx) => renderListItemHtml(block, ctx, "");
orderedListItem.toText = defaultToText;

todoListItem.toMarkdown = todoListItemToMarkdown;
todoListItem.toHTML = todoListItemToHtml;
todoListItem.toText = defaultToText;

// ---- chart / dataTable (fenced JSON) / diagram (fenced mermaid) --------------------

chart.toMarkdown = chartToMarkdown;
chart.toHTML = (block, ctx) => voidFigureHtml(block, ctx);
chart.toText = (_block, ctx) => pad(ctx) + "[chart]";
chart.fromMarkdown = {
  fence: "jul-editor-chart",
  parse(token, ctx) {
    try {
      return { id: newId(), type: "chart", props: JSON.parse(token.text) };
    } catch {
      ctx.lossy(newId(), "jul-editor-chart", "invalid-json");
      return null;
    }
  },
};

dataTable.toMarkdown = (block) => fencedJson(block, "jul-editor-datatable");
dataTable.toHTML = (block, ctx) => voidFigureHtml(block, ctx);
dataTable.toText = (_block, ctx) => pad(ctx) + "[dataTable]";
dataTable.fromMarkdown = {
  fence: "jul-editor-datatable",
  parse(token, ctx) {
    try {
      return { id: newId(), type: "dataTable", props: JSON.parse(token.text) };
    } catch {
      ctx.lossy(newId(), "jul-editor-datatable", "invalid-json");
      return null;
    }
  },
};

// Diagram exports as plain ```mermaid for GitHub/Notion interop;
// fromMarkdown also accepts the namespaced "jul-editor-mermaid" fence. The
// collision this reintroduces (a real ```mermaid codeBlock re-imports as a
// diagram) is made explicit instead: codeBlock.toMarkdown below reports it
// lossy with reason "mermaid-code-becomes-diagram".
diagram.toMarkdown = diagramToMarkdown;
diagram.toHTML = (block, ctx) => voidFigureHtml(block, ctx);
diagram.toText = (_block, ctx) => pad(ctx) + "[diagram]";
diagram.fromMarkdown = {
  fence: ["mermaid", "jul-editor-mermaid"],
  parse(token) {
    return { id: newId(), type: "diagram", props: { code: token.text } };
  },
};

// ---- marks: bold/italic/strike wrap generically; code/link stay special-cased
// in inline-md.ts/inline-html.ts (dynamic href, different escaping) --------------

// `_` cannot open/close INSIDE a word (CommonMark's intraword
// restriction is `_`-specific) -- `*` has no such restriction, so italic
// switches to it (강조/foo_bar_baz). Each mark's `markdown.parse`
// registers its `html.tag` FORM (e.g. "<strong>...</strong>") as a marked
// inline extension too (the same generic mechanism a custom mark like
// highlight uses, see from-markdown.ts's lexerFor/inlineTokensToInlines) --
// inline-md.ts's wrapMark falls back to that HTML form when `**`/`*`/`~~`
// wouldn't flank correctly (bold ending in punctuation directly before
// CJK; a marked run starting with a space), so the mark still round-trips.
// the inner group is lazy (shortest match first), so a raw
// (unescaped-looking) "</tag>" substring that's actually part of escaped
// content (inline-md.ts's escapeMdInline backslash-escapes a literal "<",
// e.g. "a</u>b" -> "a\</u>b") would otherwise end the match right there,
// leaking the rest as plain text outside the mark. `(?:\\.|[\s\S])*?`
// consumes a backslash-escaped pair as one atomic step so the scan can never
// stop in the middle of one -- it still finds the REAL closing tag past it.
const TAG_FALLBACK_BODY = "(?:\\\\.|[\\s\\S])*?";
bold.markdown = { open: "**", close: "**", parse: { start: "<strong>", tokenizer: new RegExp(`^<strong>(${TAG_FALLBACK_BODY})<\\/strong>`, "i") } };
bold.html = { tag: "strong" };
italic.markdown = { open: "*", close: "*", parse: { start: "<em>", tokenizer: new RegExp(`^<em>(${TAG_FALLBACK_BODY})<\\/em>`, "i") } };
italic.html = { tag: "em" };
strike.markdown = { open: "~~", close: "~~", parse: { start: "<del>", tokenizer: new RegExp(`^<del>(${TAG_FALLBACK_BODY})<\\/del>`, "i") } };
strike.html = { tag: "del" };
code.html = { tag: "code" };
void link; // link has no static markdown/html wrap (dynamic href) -- special-cased

// underline/subscript/superscript have no native CommonMark syntax at
// all -- their markdown.open/close IS the HTML-tag fallback form itself, so
// wrapMark's flanking-check-then-fallback logic (inline-md.ts) always lands on
// the same "<u>x</u>"-shaped output either way; `.parse` registers that exact
// tag as a marked inline extension (same mechanism bold/italic/strike's own
// HTML-fallback-readback uses) so it round-trips back on fromMarkdown too.
underline.markdown = { open: "<u>", close: "</u>", parse: { start: "<u>", tokenizer: new RegExp(`^<u>(${TAG_FALLBACK_BODY})<\\/u>`, "i") } };
underline.html = { tag: "u" };
subscript.markdown = { open: "<sub>", close: "</sub>", parse: { start: "<sub>", tokenizer: new RegExp(`^<sub>(${TAG_FALLBACK_BODY})<\\/sub>`, "i") } };
subscript.html = { tag: "sub" };
superscript.markdown = { open: "<sup>", close: "</sup>", parse: { start: "<sup>", tokenizer: new RegExp(`^<sup>(${TAG_FALLBACK_BODY})<\\/sup>`, "i") } };
superscript.html = { tag: "sup" };

// highlight: native "==x==" GFM-ish syntax (no color channel in markdown --
// inline-md.ts's wrapTextRunMd reports a color other than "default" lossy,
// but still keeps the `==...==` wrap so the highlight itself isn't lost).
// the native form can't carry a literal "=" next to the
// delimiter's own "==", nor an embedded hard break -- allow a single "=" (one
// not immediately followed by another, i.e. not the closing delimiter itself)
// and an escaped char inside the content; inline-md.ts's wrapMark falls back
// to the `<mark>` HTML form (below) instead of "==...==" for content that
// still can't round-trip that way (a literal "==" or a "\n"), and this same
// tokenizer reads BOTH forms back (marked tries a custom inline extension's
// tokenizer at every cursor position regardless of which literal `start` hint
// matched, so registering just one -- "==" -- is enough for both branches).
highlight.markdown = {
  open: "==",
  close: "==",
  parse: { start: "==", tokenizer: /^(?:==((?:\\.|=(?!=)|[^=\n])+)==|<mark>((?:\\.|[\s\S])*?)<\/mark>)/i },
};
highlight.html = {
  tag: "mark",
  attrs: (mark): Record<string, string> => {
    const color = String(mark.attrs?.color ?? "default");
    return color === "default" ? {} : { "data-jul-editor-highlight": color };
  },
};

// textColor: no markdown representation at all (a `<span>` HTML fallback
// would be unusually verbose for plain markdown output) -- inline-md.ts skips
// it from the generic mark-wrap loop entirely and reports it lossy instead,
// keeping the run's own text. HTML output still carries the color losslessly.
textColor.html = {
  tag: "span",
  attrs: (mark) => ({ "data-jul-editor-color": String(mark.attrs?.color ?? "default") }),
};

// fontFamily / fontSize: an inline `style` on a <span> (the only spelling Word, Google Docs and
// every browser agree on). Values are sanitized again on the way out and on the way back in
// (`parse`), so a hostile `style` string can never become a mark. `parse` returns null for a span
// that carries no usable value, which keeps ordinary spans from becoming marks. No markdown form
// (omitFromMarkdown): the text stays, the style is dropped silently.
fontFamily.html = {
  tag: "span",
  attrs: (mark): Record<string, string> => {
    const family = sanitizeFontFamily(mark.attrs?.family);
    return family ? { style: `font-family:${fontFamilyCss(family)}` } : {};
  },
  parse: (el) => {
    const family = sanitizeFontFamily((el as HTMLElement).style?.fontFamily);
    return family ? { type: "fontFamily", attrs: { family } } : null;
  },
};
fontSize.html = {
  tag: "span",
  attrs: (mark): Record<string, string> => {
    const size = sanitizeFontSize(mark.attrs?.size);
    return size ? { style: `font-size:${size}` } : {};
  },
  parse: (el) => {
    const size = sanitizeFontSize((el as HTMLElement).style?.fontSize);
    return size ? { type: "fontSize", attrs: { size } } : null;
  },
};

// ---- mention (inline) -----------------------------------------------------------------

mention.toMarkdown = mentionToMarkdown;
mention.toHTML = mentionToHtml;
mention.toText = mentionToText;
mention.fromMarkdownLink = mentionFromMarkdownLink;

// attaches image/embed's own toMarkdown/toHTML/toText/fromMarkdown-
// fence/fromHTML hooks (see media-serde.ts) onto the SAME `image`/`embed`
// spec objects this file's own `coreRegistry` is built from -- a plain
// side-effecting import (mutation happens at module-load time, same
// convention as every hook assignment above), so every one of this file's
// four consumers (to-markdown/to-html/from-markdown/from-html.ts) gets them
// automatically just by importing `coreRegistry` from here. Kept in a
// separate file (not inlined above) so the image/embed carve-out
// of this shared file stays a one-line addition instead of a scattered diff;
// package.json's `sideEffects` allowlist only needs to name this one file's
// src path -- media-serde.ts is reached transitively through it.
import "./media-serde.js";
// same pattern -- table's own toMarkdown/toHTML/toText hooks (colspan/
// rowspan-aware, see table-serde.ts) live in their own file, one line here.
import "./table-serde.js";