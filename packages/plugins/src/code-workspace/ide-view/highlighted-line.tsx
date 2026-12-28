import type { ReactNode } from "react";
import type { HighlightRange } from "@jul-editor/core";
import { createLowlightHighlighter } from "../../code/highlighter.js";

export const highlighter = /* @__PURE__ */ createLowlightHighlighter();

export function highlightedLine(line: string, start: number, ranges: HighlightRange[]): ReactNode[] {
  const end = start + line.length;
  const relevant = ranges.filter((range) => range.from < end && range.to > start);
  const cuts = [0, line.length, ...relevant.flatMap((range) => [Math.max(0, range.from - start), Math.min(line.length, range.to - start)])];
  const sorted = [...new Set(cuts)].sort((a, b) => a - b);
  return sorted.slice(0, -1).map((from, index) => {
    const to = sorted[index + 1]!;
    const token = relevant.filter((range) => range.from <= start + from && range.to >= start + to)
      .sort((a, b) => (a.to - a.from) - (b.to - b.from))[0]?.token;
    return <span key={from} data-jul-editor-token={token} style={token ? { color: `var(--jul-editor-code-token-${token}, var(--jul-editor-code-fg))` } : undefined}>{line.slice(from, to)}</span>;
  });
}
