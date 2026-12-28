import { WIDGET_ATTR } from "../dom.js";

export interface TextNodeSpan {
  node: Text;
  start: number;
  end: number;
}

/** Flattens a content div's Text nodes in document order, each tagged with
 * its [start,end) offset into the div's own plain text (matching
 * `plainTextOf`'s concatenation order) -- mirrors render.ts's `domPlainText`
 * walk (skip placeholder breaks and widgets) so offsets always agree
 * with what was actually rendered, whether the code has marks/mentions
 * wrapping it or not. */
export function collectTextNodes(root: HTMLElement): TextNodeSpan[] {
  const out: TextNodeSpan[] = [];
  let pos = 0;
  function walk(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      const len = (node as Text).data.length;
      if (len > 0) out.push({ node: node as Text, start: pos, end: pos + len });
      pos += len;
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      if (el.tagName === "BR" || el.hasAttribute(WIDGET_ATTR)) return;
      for (let child = el.firstChild; child; child = child.nextSibling) walk(child);
    }
  }
  for (let child = root.firstChild; child; child = child.nextSibling) walk(child);
  return out;
}

function locate(spans: readonly TextNodeSpan[], offset: number, isStart: boolean): TextNodeSpan | undefined {
  let lo = 0;
  let hi = spans.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const end = spans[mid]!.end;
    if (end < offset || (isStart && end === offset)) lo = mid + 1;
    else hi = mid;
  }
  const span = spans[lo];
  return span && offset >= span.start ? span : undefined;
}

/** Builds a real DOM `Range` for a [from,to) plain-text offset pair, possibly
 * spanning several Text nodes (adjacent marked runs). Returns null for an
 * empty/out-of-bounds range rather than throwing -- a highlighter's own
 * ranges are untrusted input the DOM may have already moved on from by the
 * time this runs (async highlight, debounced against a live-edited block). */
export function mapRangeToDOM(doc: Document, spans: readonly TextNodeSpan[], from: number, to: number): Range | null {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from >= to) return null;
  const start = locate(spans, from, true);
  const end = locate(spans, to, false);
  if (!start || !end) return null;
  const range = doc.createRange();
  try {
    range.setStart(start.node, from - start.start);
    range.setEnd(end.node, to - end.start);
  } catch {
    return null;
  }
  if (range.collapsed) return null;
  return range;
}
