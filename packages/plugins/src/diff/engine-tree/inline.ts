import { canonicalStringify, normalizeInline } from "@jul-editor/core";
import type { Inline, Registry } from "@jul-editor/core";
import { isTextInline } from "./hash.js";
import type { InlineDiffResult, InlineOp } from "./types.js";
import { diffChars } from "../engine/index.js";

/** Flattens inline content to a plain string (mentions/generic inlines as a
 * single U+FFFC each) plus a parallel per-char "signature" array used to spot
 * format-only changes (mark changes, or a same-position mention/generic
 * inline whose attrs changed even though the placeholder char didn't). */
function flattenInline(content: Inline[] | undefined, registry: Registry): { text: string; sig: string[] } {
  const list = normalizeInline(content ?? [], registry);
  let text = "";
  const sig: string[] = [];
  for (const inl of list) {
    if (isTextInline(inl)) {
      const key = canonicalStringify(inl.marks ?? []);
      text += inl.text;
      for (let i = 0; i < inl.text.length; i++) sig.push(key);
    } else {
      text += "￼";
      sig.push(canonicalStringify(inl));
    }
  }
  return { text, sig };
}

export function diffInline(
  oldContent: Inline[] | undefined,
  newContent: Inline[] | undefined,
  registry: Registry,
): InlineDiffResult {
  const a = flattenInline(oldContent, registry);
  const b = flattenInline(newContent, registry);
  const ops = diffChars(a.text, b.text) as InlineOp[];
  const result: InlineDiffResult = { ops };

  if (a.text === b.text && a.sig.length === b.sig.length) {
    const ranges: [number, number][] = [];
    let start = -1;
    for (let i = 0; i <= a.text.length; i++) {
      const differs = i < a.text.length && a.sig[i] !== b.sig[i];
      if (differs && start === -1) start = i;
      if (!differs && start !== -1) {
        ranges.push([start, i]);
        start = -1;
      }
    }
    if (ranges.length) {
      result.formatChanged = true;
      result.formatRanges = ranges;
    }
  }
  return result;
}
