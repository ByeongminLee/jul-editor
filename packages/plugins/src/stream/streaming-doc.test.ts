import type { Block } from "@jul-editor/core";
import { fromMarkdown } from "@jul-editor/core/serde";
import { describe, expect, it, vi } from "vitest";
import { StreamingDoc } from "./streaming-doc.js";

// Records what the streaming code asks the parser to read.
const parsed = vi.hoisted((): string[] => []);
vi.mock("@jul-editor/core/serde", async (load) => {
  const serde = await load<typeof import("@jul-editor/core/serde")>();
  return {
    ...serde,
    fromMarkdown: (...args: Parameters<typeof serde.fromMarkdown>) => {
      parsed.push(args[0]);
      return serde.fromMarkdown(...args);
    },
  };
});

// Ids come from newId() and are random, so equality checks drop every `id` key recursively.
function stripIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripIds) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "id")
        .map(([key, item]) => [key, stripIds(item)]),
    ) as T;
  }
  return value;
}

function oracle(full: string) {
  return stripIds(fromMarkdown(full).doc);
}

function feed(full: string, size: number): StreamingDoc {
  const stream = new StreamingDoc();
  for (let i = 0; i < full.length; i += size) stream.append(full.slice(i, i + size));
  return stream;
}

const MIXED = [
  "# 제목 있는 문서",
  "",
  "본문 문단입니다. *강조*와 **굵게**, `코드`가 들어 있습니다.",
  "",
  "- one",
  "- two",
  "  - nested a",
  "  - nested b",
  "- three",
  "",
  "```ts",
  "const a = 1;",
  "",
  "const b = 2;",
  "```",
  "",
  "| h1 | h2 |",
  "| --- | --- |",
  "| a | b |",
  "| c | d |",
  "",
  "> quoted line",
  "",
  "See [the site](https://example.com) and [ref][r].",
  "",
  "[r]: https://example.org",
  "",
].join("\n");

describe("StreamingDoc.append", () => {
  it("returns snapshots with an increasing version", () => {
    const stream = new StreamingDoc();
    const a = stream.append("Hello");
    const b = stream.append(" world\n\n");
    expect(b.version).toBeGreaterThan(a.version);
    expect(Array.isArray(a.blocks)).toBe(true);
    expect(a.stableCount).toBe(0);
    expect(b.stableCount).toBe(1);
    expect(b.blocks[0]).toMatchObject({ type: "paragraph" });
  });

  it("blocks below the previous stableCount keep id and object identity", () => {
    const stream = new StreamingDoc();
    const first = stream.append("First paragraph.\n\n");
    const kept = first.blocks[0]!;
    const keptId = kept.id;

    const second = stream.append("Second partial");
    expect(second.blocks[0]).toBe(kept);
    expect(second.blocks[0]!.id).toBe(keptId);

    const third = stream.append(" text\n\nThird");
    expect(third.blocks[0]).toBe(kept);
    expect(third.stableCount).toBeGreaterThanOrEqual(2);
  });
});

describe("StreamingDoc ids", () => {
  const idsOf = (blocks: Block[]): string[] => blocks.flatMap((block) => [block.id, ...idsOf(block.children ?? [])]);

  it("are unique, the same for every chunking, and kept when a tail block becomes stable", () => {
    const whole = idsOf(new StreamingDoc().append(MIXED).blocks);
    expect(new Set(whole).size).toBe(whole.length);
    const stream = new StreamingDoc();
    let last: Block[] = [];
    for (const char of MIXED) last = stream.append(char).blocks;
    expect(idsOf(last)).toEqual(whole);

    const other = new StreamingDoc();
    const tail = other.append("One").blocks[0]!.id;
    expect(other.append(" more.\n\nTwo").blocks[0]!.id).toBe(tail);
  });
});

describe("StreamingDoc: fences in lists", () => {
  it.each([
    "- ~~~js\n  a\n  ~~~\n\nnext\n\n",
    "- ~~~js\n  a\n\n  b\n",
    "1. a\n\n   - ```\n     x\n\n     y\n     ```\n\nnext\n\n",
    "- ~~~\n  a\n\nnext\n\nlast\n\n",
  ])("matches finish() for %j", (text) => {
    for (const size of [1, text.length]) {
      const stream = feed(text, size);
      expect(stripIds(stream.append("").blocks)).toEqual(stripIds(stream.finish().blocks));
    }
  });
});

describe("StreamingDoc.finish", () => {
  it("deep-equals fromMarkdown of the full text, ignoring ids", () => {
    expect(stripIds(feed(MIXED, 7).finish())).toEqual(oracle(MIXED));
  });

  it("matches with one-character chunks", () => {
    expect(stripIds(feed(MIXED, 1).finish())).toEqual(oracle(MIXED));
  });
});

describe("StreamingDoc.reset", () => {
  it("clears all state so the next stream starts fresh", () => {
    const stream = new StreamingDoc();
    stream.append("old one\n\nold two");
    stream.reset();
    const snap = stream.append("fresh");
    expect(snap.stableCount).toBe(0);
    expect(stripIds(stream.finish())).toEqual(oracle("fresh"));
  });
});

describe("link reference definitions arriving later", () => {
  it.each([
    ["[x]:\n  https://example.org\n\n", "[x]"],
    ["See [ref].\n\n[ref]: https://example.org\n  \"Title\"\n\n", "[ref]"],
    ["one\n\n", "\tcode\n\n", "\t  code2"],
  ])("preserves block context across chunks beginning %j", (...chunks) => {
    const stream = new StreamingDoc();
    const snapshots = chunks.map((chunk) => stream.append(chunk));
    expect(stripIds(snapshots.at(-1)!.blocks)).toEqual(stripIds(stream.finish().blocks));
  });

  it("updates an earlier link to match fromMarkdown", () => {
    const stream = new StreamingDoc();
    const before = stream.append("See [docs][d] for more.\n\n");
    const beforeFirst = stripIds(before.blocks[0]);

    const after = stream.append("[d]: http://example.com\n\n");
    expect(stripIds(after.blocks[0])).toEqual(oracle("See [docs][d] for more.\n\n[d]: http://example.com\n\n").blocks[0]);
    expect(stripIds(after.blocks[0])).not.toEqual(beforeFirst);
  });

  it.each([
    ["[long\nlabel]: https://example.org\n\n", "[long label]\n\n"],
    ["[long label]\n\n", "[long\nlabel]: https://example.org\n\n"],
    ["> See [Long\n> label].\n\n", "[long label]: https://example.org\n\n"],
    ["| a |\n|---|\n| [x\\|y] |\n\n", "[x|y]: https://example.org\n\nend\n\n"],
    ["- [x]: https://example.org/1\n\nend\n\n", "[x]: https://example.org/2\n[y]: https://example.org/3\n\n", "- [x] and [y]\n\nend\n\n"],
  ])("resolves labels like finish() for chunks beginning %j", (...chunks) => {
    const stream = new StreamingDoc();
    const last = chunks.map((chunk) => stream.append(chunk)).at(-1)!;
    expect(stripIds(last.blocks)).toEqual(stripIds(stream.finish().blocks));
    expect(JSON.stringify(last.blocks)).toContain("https://example.org");
  });

  it("replaces only the blocks that use a new label and keeps every id", () => {
    const stream = new StreamingDoc();
    const before = stream.append("Plain [other].\n\nSee [d].\n\n").blocks;
    const after = stream.append("[d]: http://example.com\n\n").blocks;
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(after.map((block) => block.id)).toEqual(before.map((block) => block.id));
  });

  it("parses an amount of text that grows linearly with the number of definitions", () => {
    const stream = new StreamingDoc();
    parsed.length = 0;
    let total = 0;
    for (let i = 0; i < 200; i++) {
      const chunk = `See [r${i}] here.\n\n[r${i}]: https://example.org/${i}\n\n`;
      total += chunk.length;
      stream.append(chunk);
    }
    expect(parsed.reduce((sum, text) => sum + text.length, 0)).toBeLessThan(total * 5);
    expect(stripIds(stream.append("").blocks)).toEqual(stripIds(stream.finish().blocks));
  });

  it("finish matches fromMarkdown when the definition comes last", () => {
    const full = "See [docs][d] for more.\n\n[d]: http://example.com";
    expect(stripIds(feed(full, 5).finish())).toEqual(oracle(full));
  });
});

// Seeded PRNG (mulberry32) so the property test is reproducible.
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CORPUS = [
  "# 제목\n\n본문 문단입니다. 한글 텍스트도 포함합니다.",
  "## Heading two\n\n*emphasis* and **strong** and `code`.",
  "- one\n- two\n  - nested a\n  - nested b\n- three",
  "1. first\n2. second\n   1. sub\n3. third",
  "```ts\nconst a = 1;\n\nconst b = 2;\n```",
  "~~~\nplain fence\n\nwith blank\n~~~",
  "| h1 | h2 |\n| --- | --- |\n| a | b |\n| c | d |",
  "> quoted line\n> second quoted",
  "See [the site](https://example.com) and [ref][r].\n\n[r]: https://example.org",
  "***\n\nAfter rule ~~gone~~ text.",
  "가나다 라마바\n한국어 줄바꿈 문단",
  "- [x] 완료 항목\n- [ ] 미완료 항목",
];

describe("property: random documents and chunkings", () => {
  it("200 docs split into random chunks 1..40 never throw and finish to fromMarkdown", () => {
    const rand = mulberry32(20260424);
    for (let docIndex = 0; docIndex < 200; docIndex++) {
      const parts = Array.from({ length: 1 + Math.floor(rand() * 6) }, () => CORPUS[Math.floor(rand() * CORPUS.length)]!);
      const full = parts.join("\n\n");

      const stream = new StreamingDoc();
      for (let i = 0; i < full.length; ) {
        const size = 1 + Math.floor(rand() * 40);
        const chunk = full.slice(i, i + size);
        expect(() => stream.append(chunk), `doc ${docIndex} append`).not.toThrow();
        i += size;
      }
      expect(stripIds(stream.finish()), `doc ${docIndex}`).toEqual(oracle(full));
    }
  });
});
