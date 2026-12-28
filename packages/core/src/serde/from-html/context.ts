import type { ParseCtx, Registry } from "../../model/schema.js";
import type { Inline } from "../../model/types.js";
import { sanitizeUrl } from "../../model/url.js";
import type { DOMParserLike, LossyEntry, PendingUpload } from "../types.js";

export interface Ctx {
  registry: Registry;
  lossy: LossyEntry[];
  pendingUploads: PendingUpload[];
}

export function resolveParser(parser?: DOMParserLike): DOMParserLike {
  if (parser) return parser;
  if (typeof DOMParser !== "undefined") return new DOMParser();
  throw new Error(
    "fromHTML needs a DOMParser: this isn't a browser, so pass `parser` (e.g. jsdom's `new JSDOM('').window.DOMParser`)",
  );
}

export function makeParseCtx(ctx: Ctx): ParseCtx {
  return {
    registry: ctx.registry,
    sanitizeUrl,
    lossy: (blockId, type, reason) => ctx.lossy.push({ blockId, type, reason }),
  };
}

// ---- node-kind helpers (numeric Node.* constants -- stable across DOM impls) ----
export function isElementNode(n: ChildNode): n is Element {
  return n.nodeType === 1;
}

export function isTextNode(n: ChildNode): boolean {
  return n.nodeType === 3;
}

export function matchesSelector(el: Element, selector: string): boolean {
  try {
    return typeof el.matches === "function" && el.matches(selector);
  } catch {
    return false;
  }
}

// Dropped entirely (never executed -- DOMParser is inert -- but also never
// even read into the model, so nothing they contain can reach toHTML/DOM
// render later): script/style/iframe/object/embed/svg/math/template/noscript.
export const DROP_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "TEMPLATE", "NOSCRIPT"]);

// Tags that end an enclosing container's "own content" run (list item /
// blockquote content-vs-children split, see splitOwnAndChildren).
export const BLOCK_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "HR", "TABLE"]);

/** Extracts clipboard text without invoking rich block or upload handlers. */
export function plainTextFromHTML(html: string, parser?: DOMParserLike): string {
  const body = resolveParser(parser).parseFromString(html, "text/html").body;
  let text = "";
  function read(node: ChildNode) {
    if (isTextNode(node)) {
      text += node.textContent ?? "";
      return;
    }
    if (!isElementNode(node) || DROP_TAGS.has(node.tagName)) return;
    if (node.tagName === "BR") text += "\n";
    const block = BLOCK_TAGS.has(node.tagName) || node.tagName === "DIV" || node.tagName === "TR";
    if (block && text && !text.endsWith("\n")) text += "\n";
    node.childNodes.forEach(read);
    if ((node.tagName === "TD" || node.tagName === "TH") && node.nextElementSibling) text += "\t";
    if (block && !text.endsWith("\n")) text += "\n";
  }
  body.childNodes.forEach(read);
  return text.replace(/\n$/, "");
}

// Collapses runs of ASCII whitespace to one space, like a browser's
// text layout does for non-`<pre>` text. Doesn't model the full CSS
// whitespace algorithm (e.g. whitespace-only text nodes right at a block
// boundary aren't specially dropped here) -- upgrade if a real paste sample
// needs it; trimEdgeWhitespace below covers the common "leading/trailing
// space around a whole block" case, which is the one that actually shows up.
export function collapseWs(s: string): string {
  return s.replace(/[\t\n\r ]+/g, " ");
}

export function trimEdgeWhitespace(content: Inline[]): Inline[] {
  if (content.length === 0) return content;
  const out = content.map((inl) => ({ ...inl }) as Inline);
  const first = out[0]!;
  if (first.type === "text") (first as { text: string }).text = (first as { text: string }).text.replace(/^\s+/, "");
  const last = out[out.length - 1]!;
  if (last.type === "text") (last as { text: string }).text = (last as { text: string }).text.replace(/\s+$/, "");
  return out.filter((inl) => !(inl.type === "text" && (inl as { text: string }).text === ""));
}
