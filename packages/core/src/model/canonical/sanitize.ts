import { sanitizeFontFamily, sanitizeFontSize } from "../font-style.js";
import type { Json, Mark } from "../types.js";
import { sanitizeImageSource, sanitizeUrl } from "../url.js";
import { deepEqual } from "./json.js";

/** Omits any prop whose value deep-equals the block spec's default (both
 * stored JSON and in-memory Block/BlockRecord.props omit default-equal values). */
export function normalizeProps(props: Record<string, Json> | undefined, defaults: Record<string, Json>): Record<string, Json> {
  const out: Record<string, Json> = {};
  const src = props ?? {};
  for (const k of Object.keys(src)) {
    const v = src[k];
    if (v === undefined) continue;
    if (Object.prototype.hasOwnProperty.call(defaults, k) && deepEqual(v, defaults[k])) continue;
    out[k] = v;
  }
  return out;
}

// Link marks are untrusted input (paste, fromMarkdown,
// stored JSON from an older/foreign client) -- sanitize here so an invalid
// href can never reach toHTML/DOM render. An invalid href drops the mark
// (keeps the run's text), it doesn't drop the whole run.
export function sanitizeLinkMarks(marks: Mark[] | undefined): Mark[] | undefined {
  if (!marks || marks.length === 0) return marks;
  const out: Mark[] = [];
  for (const m of marks) {
    if (m.type === "fontFamily" || m.type === "fontSize") {
      // untrusted value that reaches a CSS declaration: keep only a sanitized one
      const key = m.type === "fontFamily" ? "family" : "size";
      const clean = m.type === "fontFamily" ? sanitizeFontFamily(m.attrs?.[key]) : sanitizeFontSize(m.attrs?.[key]);
      if (clean !== null) out.push(clean === m.attrs?.[key] ? m : { ...m, attrs: { ...m.attrs, [key]: clean } });
      continue;
    }
    if (m.type !== "link") {
      out.push(m);
      continue;
    }
    const href = typeof m.attrs?.href === "string" ? m.attrs.href : "";
    const safe = sanitizeUrl(href, "link");
    if (safe === null) continue; // drop the mark, keep the text
    out.push(safe === href ? m : { ...m, attrs: { ...m.attrs, href: safe } });
  }
  return out;
}

// Sanitizes any prop that renders as a live URL so an
// unsafe scheme never reaches the DOM or survives a round trip -- shared by
// normalizeBlockDeep (doc-level) and store/ops.ts's opInsertBlock/opSetProps
// (a single op's own write path). Also covers embed.url (the
// link-card href for x/link providers, and the source url stored alongside
// an iframe embed) -- same treatment as image.src, one shared choke point.
function sanitizeUrlProp(props: Record<string, Json>, key: string, kind: "link" | "image", embedded = false): Record<string, Json> {
  if (typeof props[key] !== "string") return props;
  const safe = embedded ? sanitizeImageSource(props[key] as string) : sanitizeUrl(props[key] as string, kind);
  if (safe === props[key]) return props;
  const out = { ...props };
  if (!safe) delete out[key];
  else out[key] = safe;
  return out;
}

/** Block-level presentation props every block may carry (see view/dom.ts TEXT_ALIGN_ATTR). */
export const TEXT_ALIGN_VALUES = ["left", "center", "right", "justify"] as const;

export type TextAlign = (typeof TEXT_ALIGN_VALUES)[number];

const BLOCK_COLOR_TOKENS: readonly string[] = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];

/** Drops an out-of-whitelist `textAlign`/`textColor`/`backgroundColor` (stored JSON is untrusted;
 * the values reach DOM attributes and CSS selectors). */
function sanitizeStyleProps(props: Record<string, Json>): Record<string, Json> {
  let out = props;
  const drop = (key: string, ok: readonly string[]) => {
    if (!(key in out)) return;
    const v = out[key];
    if (typeof v === "string" && ok.includes(v)) return;
    if (out === props) out = { ...props };
    delete out[key];
  };
  drop("textAlign", TEXT_ALIGN_VALUES);
  drop("textColor", BLOCK_COLOR_TOKENS);
  drop("backgroundColor", BLOCK_COLOR_TOKENS);
  return out;
}

export function sanitizeBlockProps(type: string, props: Record<string, Json>): Record<string, Json> {
  props = sanitizeStyleProps(props);
  if (type === "image" || type === "attachment") return sanitizeUrlProp(props, "src", "image", type === "image");
  if (type === "embed") return sanitizeUrlProp(props, "url", "link");
  return props;
}
