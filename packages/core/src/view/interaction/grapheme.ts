import { isText } from "../../model/canonical.js";
import type { Block } from "../../model/types.js";

// ---- grapheme-cluster-aware Backspace/Delete step -----------------------
// A naive point.offset +/- 1 steps one UTF-16 code UNIT -- it splits a
// surrogate-pair emoji in two (leaving a lone, invalid surrogate in the
// model) and only eats one code point of a ZWJ family/skin-tone sequence
// instead of the whole grapheme cluster a user perceives as "one character".

/** The block's own text, unit-for-unit aligned with `Point.offset` (which
 * counts a mention/other non-text inline as exactly ONE unit, regardless of
 * its label's length -- store/store.ts's `inlineLength`) -- every non-text
 * inline becomes one placeholder code unit (U+FFFC, the same "object
 * replacement" convention view/suggestion.ts's own plainTextOf already uses)
 * so a string index always equals the matching offset unit. */
export function offsetAlignedText(content: Block["content"]): string {
  return (content ?? []).map((inl) => (isText(inl) ? inl.text : "￼")).join("");
}

/** Every grapheme-cluster boundary in `text` (0, every cluster start, and
 * text.length), ascending. Falls back to UTF-16 code-POINT boundaries
 * (surrogate-pair-safe, though not ZWJ-aware) when Intl.Segmenter isn't
 * available at all. */
export function graphemeBoundaries(text: string): number[] {
  const bounds = new Set<number>([0, text.length]);
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    for (const seg of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) bounds.add(seg.index);
  } else {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code >= 0xdc00 && code <= 0xdfff) continue; // low surrogate: belongs to the previous code point, not its own boundary
      bounds.add(i);
    }
  }
  return [...bounds].sort((a, b) => a - b);
}

/** The offset one whole grapheme cluster away from `offset`, in direction
 * `dir` (-1 backward/Backspace, 1 forward/Delete). Clamps to the string's
 * own ends. */
export function graphemeStep(text: string, offset: number, dir: -1 | 1): number {
  const bounds = graphemeBoundaries(text);
  if (dir === 1) return bounds.find((b) => b > offset) ?? text.length;
  let prev = 0;
  for (const b of bounds) {
    if (b >= offset) break;
    prev = b;
  }
  return prev;
}
