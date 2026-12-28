import { describe, expect, it } from "vitest";
import { wordifyOps } from "./word-diff.js";
import { diffChars } from "./engine/index.js";
import { applyDecisions } from "./apply-decisions.js";
import { computeInlineDiff, inlineText } from "./inline-diff.js";
import { mulberry32 } from "../highlights/langs/test-helpers.js";
import type { Block, Doc } from "@jul-editor/core";

const hunks = (a: string, b: string) => wordifyOps(diffChars(a, b)).filter((o) => o[0] !== 0);
const doc = (text: string): Doc => ({ version: 1, blocks: [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text }] } as Block] });

describe("wordifyOps", () => {
  it("turns char level typo fixes into whole word replacements", () => {
    expect(hunks("teh agent can recieve", "The agent can receive")).toEqual([[-1, "teh"], [1, "The"], [-1, "recieve"], [1, "receive"]]);
  });
  it("keeps whole word insertions and deletions as they are", () => {
    expect(hunks("a cat", "a brave cat")).toEqual([[1, "brave "]]);
    expect(hunks("a brave cat", "a cat")).toEqual([[-1, "brave "]]);
  });
  it("expands a suffix edit to the word and merges near hunks", () => {
    expect(hunks("cat", "cats")).toEqual([[-1, "cat"], [1, "cats"]]);
    expect(hunks("big red", "bag rid")).toEqual([[-1, "big red"], [1, "bag rid"]]);
  });
  it("rebuilds ops that still reproduce both strings", () => {
    const a = "the quick brown fox";
    const b = "a quicker brown dog";
    const ops = wordifyOps(diffChars(a, b));
    expect(ops.filter((o) => o[0] !== 1).map((o) => o[1]).join("")).toBe(a);
    expect(ops.filter((o) => o[0] !== -1).map((o) => o[1]).join("")).toBe(b);
  });
});

describe("computeInlineDiff granularity", () => {
  it("word is the default; char keeps fine hunks", () => {
    const a = doc("teh agent can recieve");
    const b = doc("The agent can receive");
    expect(computeInlineDiff(a, b).changes.filter((c) => c.kind === "text")).toHaveLength(2);
    expect(computeInlineDiff(a, b, { granularity: "char" }).changes.filter((c) => c.kind === "text").length).toBeGreaterThan(2);
  });
});

describe("accepting some of the hunks", () => {
  const accept = (a: string, b: string, picked: (index: number) => boolean): string => {
    const before = doc(a);
    const after = doc(b);
    const decisions = Object.fromEntries(computeInlineDiff(before, after).changes.map((c, i) => [c.id, picked(i) ? "accept" : "reject"] as const));
    return inlineText(applyDecisions(before, after, decisions).blocks[0]!.content ?? []);
  };

  it("replaces only the first word when only the first change is accepted", () => {
    expect(accept("banana one two", "read one six", (i) => i === 0)).toBe("read one two");
  });

  it("replaces exactly the accepted hunks for random word texts", () => {
    const random = mulberry32(7);
    const words = ["banana", "read", "one", "two", "six", "a", "an", "band", "sixteen", "on"];
    const text = () => Array.from({ length: 1 + Math.floor(random() * 6) }, () => words[Math.floor(random() * words.length)]).join(random() < 0.2 ? ", " : " ");
    for (let run = 0; run < 400; run++) {
      const a = text();
      const b = text();
      const label = `${a} -> ${b}`;
      const segments = computeInlineDiff(doc(a), doc(b)).blocks[0]!.segments ?? [{ kind: "same" as const, text: a, changeId: undefined }];
      const ids = [...new Set(segments.flatMap((s) => s.changeId ?? []))];
      const subsets = [() => true, () => false, ...ids.map((_, k) => (i: number) => i === k), () => random() < 0.5];
      for (const [n, pick] of subsets.entries()) {
        const picked = ids.map((_, i) => pick(i));
        // hunks are located in the old text only, so a hunk whose sides are out of step shows up here
        let expected = "";
        let at = 0;
        for (const s of segments) {
          const on = s.changeId !== undefined && picked[ids.indexOf(s.changeId)];
          if (s.kind !== "ins") {
            expect(a.slice(at, at + s.text.length), label).toBe(s.text);
            if (s.kind === "same" || !on) expected += s.text;
            at += s.text.length;
          } else if (on) expected += s.text;
        }
        const result = accept(a, b, (i) => picked[i]!);
        expect(result, label).toBe(expected);
        if (n === 0) expect(result, label).toBe(b);
        if (n === 1) expect(result, label).toBe(a);
      }
    }
  });

  it("keeps both sides of every equal run the same", () => {
    const ops = wordifyOps(diffChars("banana one two", "read one six"));
    expect(ops.filter((o) => o[0] !== 1).map((o) => o[1]).join("")).toBe("banana one two");
    expect(ops.filter((o) => o[0] !== -1).map((o) => o[1]).join("")).toBe("read one six");
  });
});
