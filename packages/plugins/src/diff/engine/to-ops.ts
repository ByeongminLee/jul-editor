import type { DiffOp } from "../word-diff.js";
import type { Run } from "./myers.js";

/** Turns token-count runs into text ops, joining tokens and merging neighbours of the same kind. */
export function runsToOps(runs: readonly Run[], tokensA: readonly string[], tokensB: readonly string[]): DiffOp[] {
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  for (const [op, count] of runs) {
    let text = "";
    if (op === 1) {
      for (let t = 0; t < count; t++) text += tokensB[j++];
    } else {
      for (let t = 0; t < count; t++) text += tokensA[i++];
      if (op === 0) j += count;
    }
    if (text === "") continue;
    const last = ops[ops.length - 1];
    if (last && last[0] === op) last[1] += text;
    else ops.push([op, text]);
  }
  return ops;
}
