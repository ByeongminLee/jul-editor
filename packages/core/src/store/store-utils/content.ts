import type { Inline, TextInline } from "../../model/types.js";

// ---- content (Inline[]) offset helpers -----------------------------------
// Offsets are UTF-16 code units; a mention counts as exactly 1 unit.
// Only text runs can be split mid-unit.
export function inlineLength(inl: Inline): number {
  return inl.type === "text" ? (inl as TextInline).text.length : 1;
}

export function contentLength(content: Inline[] | undefined): number {
  return (content ?? []).reduce((n, inl) => n + inlineLength(inl), 0);
}

function sliceText(t: TextInline, start: number, end: number): TextInline {
  return t.marks ? { type: "text", text: t.text.slice(start, end), marks: t.marks } : { type: "text", text: t.text.slice(start, end) };
}

/** Splits `content` into [before, after] at a UTF-16 offset, splitting a text
 * run's own string when the offset lands inside one. */
export function splitContentAt(content: Inline[], offset: number): [Inline[], Inline[]] {
  if (offset <= 0) return [[], content];
  const before: Inline[] = [];
  let remaining = offset;
  for (let i = 0; i < content.length; i++) {
    const inl = content[i]!;
    const len = inlineLength(inl);
    if (remaining >= len) {
      before.push(inl);
      remaining -= len;
      continue;
    }
    if (remaining > 0 && inl.type === "text") {
      before.push(sliceText(inl as TextInline, 0, remaining));
      const after: Inline[] = [sliceText(inl as TextInline, remaining, len), ...content.slice(i + 1)];
      return [before, after];
    }
    return [before, content.slice(i)];
  }
  return [before, []];
}

export function sliceContent(content: Inline[], from: number, to: number): Inline[] {
  const [, afterFrom] = splitContentAt(content, from);
  const [mid] = splitContentAt(afterFrom, to - from);
  return mid;
}

export function spliceContent(content: Inline[], from: number, to: number, insert: Inline[]): Inline[] {
  const [before] = splitContentAt(content, from);
  const [, after] = splitContentAt(content, to);
  return [...before, ...insert, ...after];
}
