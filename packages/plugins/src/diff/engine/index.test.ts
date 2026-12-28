import { describe, expect, it } from "vitest";
import { diffChars, diffWords } from "./index.js";
import type { DiffOp } from "../word-diff.js";

const ALPHABET = ["a", "b", "c", " ", "\n", "한", "글", "국", "😀", "😁"];

function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomString(rng: () => number, maxLen: number): string {
  const len = Math.floor(rng() * (maxLen + 1));
  let s = "";
  for (let i = 0; i < len; i++) s += ALPHABET[Math.floor(rng() * ALPHABET.length)];
  return s;
}

const joinSide = (ops: DiffOp[], keep: (op: -1 | 0 | 1) => boolean): string =>
  ops.filter((o) => keep(o[0])).map((o) => o[1]).join("");

// Lone surrogates are never allowed in an op: a pair must stay together.
const wellFormed = (s: string): boolean => !/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(s);

// Reference O(n*m) DP: longest common subsequence over code points.
function lcsLength(a: string[], b: string[]): number {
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

const structuralChecks = (ops: DiffOp[]): void => {
  for (const [, text] of ops) {
    expect(text.length).toBeGreaterThan(0);
    expect(wellFormed(text)).toBe(true);
  }
  for (let i = 0; i + 1 < ops.length; i++) {
    const cur = ops[i] as DiffOp;
    const next = ops[i + 1] as DiffOp;
    expect(cur[0]).not.toBe(next[0]);
    // deletions come before insertions inside a change
    expect(cur[0] === 1 && next[0] === -1).toBe(false);
  }
};

describe("diffChars and diffWords reconstruct both sides", () => {
  it("rebuilds a and b from the ops for 500 seeded random pairs", () => {
    const rng = mulberry32(42);
    for (let t = 0; t < 500; t++) {
      const a = randomString(rng, 40);
      const b = randomString(rng, 40);
      for (const diff of [diffChars, diffWords]) {
        const ops = diff(a, b);
        expect(joinSide(ops, (op) => op !== 1)).toBe(a);
        expect(joinSide(ops, (op) => op !== -1)).toBe(b);
      }
    }
  });
  it("keeps the structural rules (no empty ops, no adjacent same type, deletions first, surrogates whole)", () => {
    const rng = mulberry32(99);
    for (let t = 0; t < 500; t++) {
      const a = randomString(rng, 40);
      const b = randomString(rng, 40);
      structuralChecks(diffChars(a, b));
      structuralChecks(diffWords(a, b));
    }
  });
});

describe("diffChars minimal edit", () => {
  it("changes as few code points as the O(n*m) DP reference for pairs up to 60 chars", () => {
    const rng = mulberry32(2024);
    for (let t = 0; t < 300; t++) {
      const a = randomString(rng, 60);
      const b = randomString(rng, 60);
      const ca = Array.from(a);
      const cb = Array.from(b);
      const expected = ca.length + cb.length - 2 * lcsLength(ca, cb);
      const changed = diffChars(a, b)
        .filter((o: DiffOp) => o[0] !== 0)
        .reduce((sum: number, o: DiffOp) => sum + Array.from(o[1]).length, 0);
      expect(changed).toBe(expected);
    }
  });
});

describe("diffChars exact results", () => {
  it("keeps the shared prefix and reports the changed tail", () => {
    expect(diffChars("abc", "abd")).toEqual([[0, "ab"], [-1, "c"], [1, "d"]]);
  });
  it("reports a pure suffix insertion", () => {
    expect(diffChars("cat", "cats")).toEqual([[0, "cat"], [1, "s"]]);
  });
  it("treats an emoji as one unit and orders deletion before insertion", () => {
    expect(diffChars("a😀b", "a😁b")).toEqual([[0, "a"], [-1, "😀"], [1, "😁"], [0, "b"]]);
  });
});

describe("diffWords exact results", () => {
  it("diffs word tokens so spaces and newlines stay as shared tokens", () => {
    expect(diffWords("hello  world\n", "hello  there\n")).toEqual([[0, "hello  "], [-1, "world"], [1, "there"], [0, "\n"]]);
  });
  it("keeps a Korean word whole", () => {
    expect(diffWords("한국어 단어", "한국어 낱말")).toEqual([[0, "한국어 "], [-1, "단어"], [1, "낱말"]]);
  });
});

describe("edge cases", () => {
  it.each([
    ["diffChars", diffChars],
    ["diffWords", diffWords],
  ])("%s returns no ops for two empty strings", (_, diff) => {
    expect(diff("", "")).toEqual([]);
  });
  it.each([
    ["diffChars", diffChars],
    ["diffWords", diffWords],
  ])("%s returns one equal op for identical strings", (_, diff) => {
    expect(diff("abc 한글", "abc 한글")).toEqual([[0, "abc 한글"]]);
  });
  it.each([
    ["diffChars", diffChars],
    ["diffWords", diffWords],
  ])("%s returns one insert when a is empty", (_, diff) => {
    expect(diff("", "abc")).toEqual([[1, "abc"]]);
  });
  it.each([
    ["diffChars", diffChars],
    ["diffWords", diffWords],
  ])("%s returns one delete when b is empty", (_, diff) => {
    expect(diff("abc", "")).toEqual([[-1, "abc"]]);
  });
});

describe("fallback when the edit script is too long", () => {
  it("keeps the common prefix and suffix and replaces the middle as one delete and one insert", () => {
    const a = "p" + "x".repeat(4500) + "s";
    const b = "p" + "y".repeat(4500) + "s";
    expect(diffChars(a, b)).toEqual([[0, "p"], [-1, "x".repeat(4500)], [1, "y".repeat(4500)], [0, "s"]]);
  });
  it("still reconstructs both strings when the fallback is used with no shared text", () => {
    const a = "x".repeat(4001);
    const b = "y".repeat(4001);
    const ops = diffChars(a, b);
    expect(joinSide(ops, (op) => op !== 1)).toBe(a);
    expect(joinSide(ops, (op) => op !== -1)).toBe(b);
    structuralChecks(ops);
  });
});
