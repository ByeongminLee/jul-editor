import type { BlockSpec, ChildrenKind, Registry } from "../schema.js";
import type { Inline, Mark, TextInline } from "../types.js";
import { canonicalStringify, isText } from "./json.js";
import { sanitizeLinkMarks } from "./sanitize.js";

/** Sanitizes, deduplicates and sorts marks in registry order. */
export function normalizeMarks(marks: Mark[] | undefined, registry: Registry): Mark[] | undefined {
  const sanitized = sanitizeLinkMarks(marks);
  if (!sanitized || sanitized.length === 0) return undefined;
  const seen = new Map<string, Mark>();
  for (const m of sanitized) {
    seen.set(canonicalStringify(m), m);
  }
  const deduped = [...seen.values()];
  deduped.sort((a, b) => {
    const oa = registry.markOrder.get(a.type) ?? Number.MAX_SAFE_INTEGER;
    const ob = registry.markOrder.get(b.type) ?? Number.MAX_SAFE_INTEGER;
    if (oa !== ob) return oa - ob;
    return canonicalStringify(a) < canonicalStringify(b) ? -1 : 1;
  });
  return deduped.length ? deduped : undefined;
}

/** Merges adjacent text runs with equal (normalized) marks, drops empty runs,
 * sorts/dedupes each run's marks. Non-text inlines (mention, etc.) pass through. */
export function normalizeInline(
  inlines: Inline[] | undefined,
  registry: Registry,
  opts: { stripMarks?: boolean } = {},
): Inline[] {
  const list = inlines ?? [];
  const step1: Inline[] = list.map((inl) => {
    if (isText(inl)) {
      const marks = opts.stripMarks ? undefined : normalizeMarks(inl.marks, registry);
      const t: TextInline = marks ? { type: "text", text: inl.text, marks } : { type: "text", text: inl.text };
      return t;
    }
    return inl;
  });

  const merged: Inline[] = [];
  for (const inl of step1) {
    if (isText(inl) && inl.text === "") continue;
    const prev = merged[merged.length - 1];
    if (isText(inl) && prev && isText(prev)) {
      const prevKey = canonicalStringify(prev.marks ?? []);
      const curKey = canonicalStringify(inl.marks ?? []);
      if (prevKey === curKey) {
        prev.text += inl.text;
        continue;
      }
    }
    merged.push(inl);
  }

  return merged;
}

/** Flattens code to a single unmarked run, preserving mention labels. */
export function normalizeCodeContent(content: Inline[]): TextInline[] {
  const text = content.map((inl) => {
    if (isText(inl)) return inl.text;
    const label = inl.attrs?.label;
    return typeof label === "string" && label ? `@${label}` : "";
  }).join("");
  return text ? [{ type: "text", text }] : [];
}

/** Whether `childType` may live under a container of `containerType` with the
 * given `containerChildren` allow-list (checks both directions: the container's
 * children allow-list AND the child's own `parent` allow-list). Exported for
 * reuse by the store's indent/outdent (they need the same admission rule). */
export function admit(
  childType: string,
  childSpec: BlockSpec | undefined,
  containerType: string | null,
  containerChildren: ChildrenKind,
): boolean {
  if (containerChildren === "none") return false;
  if (Array.isArray(containerChildren) && !containerChildren.includes(childType)) return false;
  if (childSpec?.parent && (containerType === null || !childSpec.parent.includes(containerType))) return false;
  return true;
}

// Precondition fix: a doc must always end somewhere a text
// cursor can be placed. Any block whose own content kind isn't 'inline'/'code'
// has no such slot at its end -- this covers true leaf voids (content:'none',
// children:'none', e.g. divider/image) AND container-only blocks like table
// (content:'none', children:['tableRow']): a doc ending in a table needs the
// same trailing paragraph a doc ending in a divider needs.
export function endsWithoutCursorSlot(spec: BlockSpec): boolean {
  return spec.content !== "inline" && spec.content !== "code";
}
