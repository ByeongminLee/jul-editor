import { describe, expect, it } from "vitest";
import { myersDiff, type Run } from "./myers.js";

const arr = (xs: number[]): Int32Array => Int32Array.from(xs);

function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Reference LCS length (O(n*m) DP) used to check the minimal edit count.
function lcsLength(a: Int32Array, b: Int32Array): number {
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  const cell = (i: number, j: number): number => dp[i]?.[j] as number;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const row = dp[i] as number[];
      row[j] = a[i - 1] === b[j - 1] ? cell(i - 1, j - 1) + 1 : Math.max(cell(i - 1, j), cell(i, j - 1));
    }
  }
  return cell(a.length, b.length);
}

// Rebuild the old and new sequences from the runs.
function reconstruct(runs: Run[], a: Int32Array, b: Int32Array): { oldSide: number[]; newSide: number[] } {
  const oldSide: number[] = [];
  const newSide: number[] = [];
  let i = 0;
  let j = 0;
  for (const [op, count] of runs) {
    for (let k = 0; k < count; k++) {
      if (op === 0) {
        oldSide.push(a[i++] as number);
        newSide.push(b[j++] as number);
      } else if (op === -1) {
        oldSide.push(a[i++] as number);
      } else {
        newSide.push(b[j++] as number);
      }
    }
  }
  return { oldSide, newSide };
}

describe("myersDiff", () => {
  it("returns one equal run for identical sequences", () => {
    expect(myersDiff(arr([1, 2]), arr([1, 2]))).toEqual([[0, 2]]);
  });
  it("returns no runs for two empty sequences", () => {
    expect(myersDiff(arr([]), arr([]))).toEqual([]);
  });
  it("reports everything as insertion when the old side is empty", () => {
    expect(myersDiff(arr([]), arr([1, 2]))).toEqual([[1, 2]]);
  });
  it("reports everything as deletion when the new side is empty", () => {
    expect(myersDiff(arr([1, 2]), arr([]))).toEqual([[-1, 2]]);
  });
  it("strips the common prefix and suffix and reports the middle change", () => {
    expect(myersDiff(arr([1, 2, 3, 4, 5]), arr([1, 2, 9, 4, 5]))).toEqual([[0, 2], [-1, 1], [1, 1], [0, 2]]);
  });
  it("reports a pure trailing insertion after the common prefix", () => {
    expect(myersDiff(arr([1, 2]), arr([1, 2, 3]))).toEqual([[0, 2], [1, 1]]);
  });
  it("reports a pure trailing deletion after the common prefix", () => {
    expect(myersDiff(arr([1, 2, 3]), arr([1, 2]))).toEqual([[0, 2], [-1, 1]]);
  });
  it("emits deletions before insertions inside a change", () => {
    expect(myersDiff(arr([1, 2, 3]), arr([4, 5, 6]))).toEqual([[-1, 3], [1, 3]]);
  });
  it("returns null when the edit count exceeds maxEditLength", () => {
    expect(myersDiff(arr([1, 2, 3, 4]), arr([5, 6, 7, 8]), { maxEditLength: 3 })).toBeNull();
  });
  it("returns runs when the edit count is exactly maxEditLength", () => {
    expect(myersDiff(arr([1, 2]), arr([3]), { maxEditLength: 3 })).not.toBeNull();
  });
  it("uses a default maxEditLength of 4000", () => {
    const big = arr(Array.from({ length: 4001 }, (_, i) => i));
    expect(myersDiff(big, arr([]))).toBeNull();
    const atLimit = arr(Array.from({ length: 4000 }, (_, i) => i));
    expect(myersDiff(atLimit, arr([]))).toEqual([[-1, 4000]]);
  });
  it("finds a minimal edit script and reconstructs both sides for random sequences", () => {
    const rng = mulberry32(3);
    for (let t = 0; t < 300; t++) {
      const a = arr(Array.from({ length: Math.floor(rng() * 25) }, () => Math.floor(rng() * 4)));
      const b = arr(Array.from({ length: Math.floor(rng() * 25) }, () => Math.floor(rng() * 4)));
      const runs = myersDiff(a, b);
      expect(runs).not.toBeNull();
      const edits = (runs ?? []).filter((r: Run) => r[0] !== 0).reduce((sum: number, r: Run) => sum + r[1], 0);
      expect(edits).toBe(a.length + b.length - 2 * lcsLength(a, b));
      const { oldSide, newSide } = reconstruct(runs ?? [], a, b);
      expect(oldSide).toEqual(Array.from(a));
      expect(newSide).toEqual(Array.from(b));
    }
  });
});
