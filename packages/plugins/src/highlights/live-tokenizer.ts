import type { HighlightRange } from "@jul-editor/core";
import type { LineLexer } from "./runtime/lexer.js";
import { LineScanner } from "./runtime/scanner.js";

// One cached line. `tokens` use line-local offsets so a reused line only needs
// its offset shifted when lines above it change length.
interface LineEntry<S> {
  text: string;
  startState: S;
  endState: S;
  tokens: HighlightRange[];
}

export interface LiveUpdate {
  /** Sorted, non-overlapping ranges over the whole code, UTF-16 offsets. */
  ranges: HighlightRange[];
  /** How many lines were actually lexed by this update. */
  relexedLines: number;
}

/** Incremental tokenizer for one code string that is edited over time. Lines
 * are compared to the previous text: the unchanged prefix and suffix are
 * reused, the changed middle is re-lexed, and lexing stops as soon as a
 * re-lexed line ends in the same state the old line started in (the rest of
 * the old suffix is then valid as-is). */
export class LiveTokenizer<S extends string | number> {
  private lines: LineEntry<S>[] = [];

  constructor(private readonly lexer: LineLexer<S>) {}

  update(code: string): LiveUpdate {
    const next = code.split("\n");
    const old = this.lines;
    const minLen = Math.min(old.length, next.length);
    const delta = old.length - next.length;

    let p = 0;
    while (p < minLen && old[p]!.text === next[p]) p++;
    let s = 0;
    while (s < minLen - p && old[old.length - 1 - s]!.text === next[next.length - 1 - s]) s++;

    const out: LineEntry<S>[] = old.slice(0, p);
    let state = out.length > 0 ? out[out.length - 1]!.endState : this.lexer.initial;
    let relexedLines = 0;

    for (let i = p; i < next.length; ) {
      const text = next[i]!;
      const scanner = new LineScanner(text, 0);
      const endState = this.lexer.lexLine(text, state, scanner);
      relexedLines++;
      out.push({ text, startState: state, endState, tokens: scanner.tokens });
      i++;
      // Lines from i on are an unchanged suffix; if the state here matches the
      // old line's start state, every later line lexes exactly as before.
      if (i >= next.length - s) {
        const oi = i + delta;
        if (oi < old.length && endState === old[oi]!.startState) {
          for (let k = oi; k < old.length; k++) out.push(old[k]!);
          break;
        }
      }
      state = endState;
    }

    this.lines = out;
    return { ranges: collectRanges(out), relexedLines };
  }
}

function collectRanges<S>(lines: LineEntry<S>[]): HighlightRange[] {
  const ranges: HighlightRange[] = [];
  let offset = 0;
  for (const line of lines) {
    for (const t of line.tokens) ranges.push({ from: offset + t.from, to: offset + t.to, token: t.token });
    offset += line.text.length + 1;
  }
  return ranges;
}
