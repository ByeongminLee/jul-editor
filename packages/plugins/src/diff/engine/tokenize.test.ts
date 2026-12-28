import { describe, expect, it } from "vitest";
import { tokenizeChars, tokenizeWords } from "./tokenize.js";

const ALPHABET = ["a", "b", "z", " ", "\t", "\n", ",", ".", "_", "-", "1", "한", "글", "국", "😀", "😁"];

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

describe("tokenizeChars", () => {
  it("splits by code point and keeps surrogate pairs whole", () => {
    expect(tokenizeChars("ab😀")).toEqual(["a", "b", "😀"]);
    expect(tokenizeChars("😀😁")).toEqual(["😀", "😁"]);
  });
  it("keeps Hangul syllables as single tokens", () => {
    expect(tokenizeChars("한a글")).toEqual(["한", "a", "글"]);
  });
  it("returns no tokens for an empty string", () => {
    expect(tokenizeChars("")).toEqual([]);
  });
  it("produces single code point tokens that join back to the input", () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 300; i++) {
      const s = randomString(rng, 30);
      const tokens = tokenizeChars(s);
      expect(tokens.join("")).toBe(s);
      for (const t of tokens) expect(Array.from(t)).toHaveLength(1);
    }
  });
});

describe("tokenizeWords", () => {
  it("groups word runs, whitespace runs and single newlines", () => {
    expect(tokenizeWords("hello  world\n")).toEqual(["hello", "  ", "world", "\n"]);
  });
  it("emits every newline as its own token", () => {
    expect(tokenizeWords("a\n\nb")).toEqual(["a", "\n", "\n", "b"]);
  });
  it("keeps Korean words together", () => {
    expect(tokenizeWords("한국어 단어")).toEqual(["한국어", " ", "단어"]);
  });
  it("treats underscore as a word character and other punctuation as single tokens", () => {
    expect(tokenizeWords("foo_bar-baz")).toEqual(["foo_bar", "-", "baz"]);
    expect(tokenizeWords("a,.b")).toEqual(["a", ",", ".", "b"]);
    expect(tokenizeWords("v2.0")).toEqual(["v2", ".", "0"]);
  });
  it("keeps tabs inside a whitespace run without crossing a newline", () => {
    expect(tokenizeWords("  \t x")).toEqual(["  \t ", "x"]);
    expect(tokenizeWords("a \n b")).toEqual(["a", " ", "\n", " ", "b"]);
  });
  it("emits an emoji as one token without splitting its surrogate pair", () => {
    expect(tokenizeWords("a😀b")).toEqual(["a", "😀", "b"]);
  });
  it("returns no tokens for an empty string", () => {
    expect(tokenizeWords("")).toEqual([]);
  });
  it("joins back to the input for random strings", () => {
    const rng = mulberry32(11);
    for (let i = 0; i < 300; i++) {
      const s = randomString(rng, 30);
      expect(tokenizeWords(s).join("")).toBe(s);
    }
  });
});
