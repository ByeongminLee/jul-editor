import type { DiffOp } from "../word-diff.js";
import { TokenInterner, internAll } from "./intern.js";
import { myersDiff } from "./myers.js";
import { runsToOps } from "./to-ops.js";
import { tokenizeChars, tokenizeWords } from "./tokenize.js";

// ponytail: trace memory grows with D^2; 1000 keeps the worst case near 4 MB. Switch myers.ts to a linear-space variant if larger edits must stay fine-grained.
const EDITOR_MAX_EDIT_LENGTH = 1000;

/** Character-level diff: ops of [-1 | 0 | 1, text]. */
export function diffChars(a: string, b: string): DiffOp[] {
  return diffTokens(tokenizeChars(a), tokenizeChars(b));
}

/** Word-level diff: words, whitespace runs and newlines are tokens. */
export function diffWords(a: string, b: string): DiffOp[] {
  return diffTokens(tokenizeWords(a), tokenizeWords(b));
}

function diffTokens(ta: string[], tb: string[]): DiffOp[] {
  const interner = new TokenInterner();
  const runs = myersDiff(internAll(ta, interner), internAll(tb, interner), {
    maxEditLength: EDITOR_MAX_EDIT_LENGTH,
  });
  return runs ? runsToOps(runs, ta, tb) : fallbackOps(ta, tb);
}

// Edit script too long: keep the shared prefix and suffix, replace the middle wholesale.
function fallbackOps(ta: string[], tb: string[]): DiffOp[] {
  let p = 0;
  const limit = Math.min(ta.length, tb.length);
  while (p < limit && ta[p] === tb[p]) p++;
  let s = 0;
  while (s < limit - p && ta[ta.length - 1 - s] === tb[tb.length - 1 - s]) s++;
  const ops: DiffOp[] = [
    [0, ta.slice(0, p).join("")],
    [-1, ta.slice(p, ta.length - s).join("")],
    [1, tb.slice(p, tb.length - s).join("")],
    [0, ta.slice(ta.length - s).join("")],
  ];
  return ops.filter((o) => o[1] !== "");
}
