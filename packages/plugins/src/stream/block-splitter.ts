import { stepFence, type FenceState } from "./fences.js";
import { stepHtml, type HtmlState } from "./html-blocks.js";

export { scanFences } from "./fences.js";

// Splits a streamed Markdown buffer into a part that cannot change any more ("stable") and the
// part that is still growing ("tail"). A boundary is a complete blank line outside fenced code
// and outside raw HTML blocks that close on a tag or marker rather than a blank line.
// A blank line is not a boundary when the block before it may continue after it: a list (the
// next line is a list marker or indented) or indented code (the next line is indented 4 or more).
// Running tables need no rule of their own: a table has no blank line inside it.

export interface Split {
  stable: string;
  tail: string;
}

const LIST_MARKER = /^ {0,3}([-*+]|\d{1,9}[.)])(\s|$)/;
const INDENT2 = /^ {2,}\S/;
const INDENT4 = /^(?: {4}| {0,3}\t)/;

export function splitStable(text: string): Split {
  const lines = text.split("\n");
  let fence: FenceState = { open: false };
  let html: HtmlState = { until: null };
  let listOpen = false;
  let blockStart = true;
  let indentedBefore = false;
  let boundary = 0;
  // The last complete blank line seen; it becomes a boundary once a later non-blank line arrives.
  let candidate: { end: number; listOpen: boolean; indented: boolean } | null = null;
  let pos = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const complete = i < lines.length - 1;
    const end = pos + line.length + (complete ? 1 : 0);
    pos = end;

    if (line.trim() === "") {
      if (!fence.open && !html.until) {
        if (complete) candidate = { end, listOpen, indented: indentedBefore };
        blockStart = true;
      }
      continue;
    }

    if (candidate) {
      const continues =
        (candidate.listOpen && (LIST_MARKER.test(line) || INDENT2.test(line))) || INDENT4.test(line);
      if (!continues) boundary = candidate.end;
      candidate = null;
    }

    // Lines inside an open raw HTML block belong to it, blank lines included.
    if (html.until) {
      html = stepHtml(html, line);
      blockStart = !html.until;
      indentedBefore = /^[ \t]/.test(line);
      continue;
    }

    if (!fence.open) {
      if (LIST_MARKER.test(line)) listOpen = true;
      else if (blockStart) listOpen = listOpen && INDENT2.test(line);
    }
    const wasOpen = fence.open;
    fence = stepFence(fence, line);
    // A closing fence ends its block; the next line starts a new one even without a blank line.
    blockStart = wasOpen && !fence.open;
    if (!wasOpen) html = stepHtml(html, line);
    indentedBefore = /^[ \t]/.test(line);
  }

  // At the end of the text a blank line is a boundary unless the block before it may continue
  // (a list, or an indented block that a further indented line would extend).
  if (candidate && !candidate.listOpen && !candidate.indented) boundary = candidate.end;

  return { stable: text.slice(0, boundary), tail: text.slice(boundary) };
}
