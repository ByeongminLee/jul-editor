import { COLOR_PALETTE } from "../../model/builtins.js";

// Only font-weight/font-style are ever read off an inline style attribute
// ("속성은 전부 버리고 href/src만 sanitizeUrl을 거쳐 추출한다" --
// same spirit for style: read only these two properties, ignore everything
// else). An explicit "normal"/"400" overrides a <b>/<strong>/<em>/<i> tag's
// default (the Google Docs `<b style="font-weight:normal" id="docs-internal-
// guid-...">` paste wrapper is "not bold" this way, generically, with no
// tag-name or id special-casing needed).
export function styleWeight(el: Element): "bold" | "normal" | undefined {
  const fw = (el as HTMLElement).style?.fontWeight?.toLowerCase().trim();
  if (!fw) return undefined;
  const n = Number(fw);
  if (!Number.isNaN(n)) return n >= 600 ? "bold" : "normal";
  if (fw === "bold" || fw === "bolder") return "bold";
  if (fw === "normal" || fw === "lighter") return "normal";
  return undefined;
}

export function styleItalic(el: Element): "italic" | "normal" | undefined {
  const fs = (el as HTMLElement).style?.fontStyle?.toLowerCase().trim();
  if (fs === "italic" || fs === "oblique") return "italic";
  if (fs === "normal") return "normal";
  return undefined;
}

export function computeBold(tag: string, weight: "bold" | "normal" | undefined): boolean {
  if (weight === "bold") return true;
  if (weight === "normal") return false;
  return tag === "STRONG" || tag === "B";
}

export function computeItalic(tag: string, style: "italic" | "normal" | undefined): boolean {
  if (style === "italic") return true;
  if (style === "normal") return false;
  return tag === "EM" || tag === "I";
}

// Google Docs (and other rich-text sources) spell underline/
// sub/sup as an inline style on a plain <span> (`text-decoration:underline`,
// `vertical-align:super|sub`), never our own <u>/<sub>/<sup> tags -- read
// that style the same way styleWeight/styleItalic already do for bold/
// italic. underline/subscript/superscript are excluded from the generic
// registry-driven tag loop below (like bold/italic/strike/code/link/
// textColor already are) so each gets exactly one check here that covers
// BOTH its own tag name and this style spelling, instead of two independent
// paths that could double up a mark.
function styleUnderline(el: Element): boolean {
  return ((el as HTMLElement).style?.textDecoration ?? "").toLowerCase().includes("underline");
}

export function styleVerticalAlign(el: Element): "super" | "sub" | undefined {
  const va = (el as HTMLElement).style?.verticalAlign?.toLowerCase().trim();
  return va === "super" || va === "sub" ? va : undefined;
}

export function computeUnderline(tag: string, el: Element): boolean {
  return tag === "U" || styleUnderline(el);
}

export function computeSubscript(tag: string, va: "super" | "sub" | undefined): boolean {
  return tag === "SUB" || va === "sub";
}

export function computeSuperscript(tag: string, va: "super" | "sub" | undefined): boolean {
  return tag === "SUP" || va === "super";
}

// fromHTML only ever accepts a COLOR_PALETTE token for
// textColor/highlight (model/builtins.ts's own contract) -- anything else
// (a hostile `url(x)`/`javascript:x`, or just foreign markup's own color
// scheme) is dropped rather than stored verbatim, same spirit as href/src
// going through sanitizeUrl.
export function sanitizeColorToken(v: string | null): string | undefined {
  return v && (COLOR_PALETTE as readonly string[]).includes(v) ? v : undefined;
}
