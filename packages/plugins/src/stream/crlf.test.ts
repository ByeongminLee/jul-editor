import { describe, expect, it } from "vitest";
import { scanFences, splitStable } from "./block-splitter.js";
import { StreamingDoc } from "./streaming-doc.js";
import type { Block } from "@jul-editor/core";

// CRLF line endings: a "\r" at the end of a line must not change how the splitter, the fence
// tracker or the HTML block tracker reads that line. The text itself is never rewritten.

function stripIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripIds);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "id")
        .map(([key, item]) => [key, stripIds(item)]),
    );
  }
  return value;
}

// The parser appends an empty paragraph when input ends after a table, rule or definition.
// The snapshot drops that artifact, so it is dropped on the finish() side before comparing.
function finishBlocks(doc: StreamingDoc): Block[] {
  const blocks = doc.finish().blocks;
  const last = blocks[blocks.length - 1];
  return last && last.type === "paragraph" && (!last.content || last.content.length === 0) ? blocks.slice(0, -1) : blocks;
}

function streamWhole(text: string): unknown {
  const doc = new StreamingDoc();
  const snap = doc.append(text);
  return { snap: stripIds(snap.blocks), finish: stripIds(finishBlocks(doc)) };
}

function streamChunks(text: string, cuts: number[]): unknown {
  const doc = new StreamingDoc();
  let snap = doc.append("");
  let start = 0;
  for (const cut of [...cuts, text.length]) {
    if (cut <= start) continue;
    snap = doc.append(text.slice(start, cut));
    start = cut;
  }
  return { snap: stripIds(snap.blocks), finish: stripIds(finishBlocks(doc)) };
}

function expectSameAsFinish(result: unknown): void {
  const { snap, finish } = result as { snap: unknown; finish: unknown };
  expect(snap).toEqual(finish);
}

const EXAMPLE = "~~~\ntilde fence\n~~~\r\n\r\n";

describe("CRLF (a): streamed example equals finish()", () => {
  it("one append", () => {
    expectSameAsFinish(streamWhole(EXAMPLE));
  });

  it("split between \\r and \\n", () => {
    const cut = EXAMPLE.indexOf("\r\n") + 1;
    expectSameAsFinish(streamChunks(EXAMPLE, [cut]));
  });

  it("every single cut position", () => {
    for (let cut = 1; cut < EXAMPLE.length; cut++) {
      expectSameAsFinish(streamChunks(EXAMPLE, [cut]));
    }
  });

  it("one character per append", () => {
    const cuts = Array.from({ length: EXAMPLE.length - 1 }, (_, i) => i + 1);
    expectSameAsFinish(streamChunks(EXAMPLE, cuts));
  });
});

describe("CRLF (b): line matching ignores one trailing \\r", () => {
  it("scanFences treats a \\r-terminated closer as a closer", () => {
    expect(scanFences("```\r")).toMatchObject({ open: true });
    expect(scanFences("```js\r\ncode\r\n```\r")).toMatchObject({ open: false });
    expect(scanFences("~~~\r\ncode\r\n~~~\r")).toMatchObject({ open: false });
    expect(scanFences("```\ncode\r\n```\r")).toMatchObject({ open: false });
  });

  it("splitStable treats a \\r-terminated closer as the end of a fence", () => {
    // A blank line inside the open fence is not a boundary; after the closer it is.
    expect(splitStable("~~~\r\nx\r\n\r\ny\r\n")).toEqual({ stable: "", tail: "~~~\r\nx\r\n\r\ny\r\n" });
    expect(splitStable("~~~\r\nx\r\n~~~\r\n\r\nnext")).toEqual({ stable: "~~~\r\nx\r\n~~~\r\n\r\n", tail: "next" });
    expect(splitStable("~~~\nx\n~~~\n\nnext")).toEqual({ stable: "~~~\nx\n~~~\n\n", tail: "next" });
  });

  it("splitStable treats \\r\\n\\r\\n as a boundary", () => {
    expect(splitStable("para one\r\n\r\npara two")).toEqual({ stable: "para one\r\n\r\n", tail: "para two" });
  });

  it("a lone \\r line counts as blank", () => {
    expect(splitStable("para one\n\r\npara two")).toEqual({ stable: "para one\n\r\n", tail: "para two" });
  });

  it("an HTML block closes on a \\r-terminated end marker", () => {
    const text = "<pre>\r\nline\r\n\r\nline2\r\n</pre>\r\n\r\nafter";
    expect(splitStable(text)).toEqual({ stable: "<pre>\r\nline\r\n\r\nline2\r\n</pre>\r\n\r\n", tail: "after" });
  });
});

// Seeded corpus generator (mulberry32) so failures are reproducible.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES: Array<(r: () => number) => string> = [
  (r) => `\`\`\`${pick(r, ["js", "", "ts"])}\nconst v${Math.floor(r() * 9)} = 1;\n\nafter blank\n\`\`\``,
  (r) => `~~~${pick(r, ["", "py"])}\ncode line\n${r() < 0.5 ? "\n" : ""}more\n~~~`,
  (r) => `<pre>\nkeep\n\nthis\n${r() < 0.5 ? "</pre>" : ""}`.replace(/\n$/, ""),
  (r) => `<div>\nblock ${Math.floor(r() * 9)}\n</div>`,
  (r) => `- item a\n- item b\n${r() < 0.5 ? "  continued" : "- item c"}`,
  (r) => `1. one\n2. two\n\n   indented para`,
  (r) => `| a | b |\n|---|---|\n| ${Math.floor(r() * 9)} | 2 |`,
  (r) => `# Heading ${Math.floor(r() * 9)}`,
  (r) => `Paragraph with *em* and \`code\` ${Math.floor(r() * 9)}.`,
  (r) => `> quoted ${Math.floor(r() * 9)}\n> more`,
  (r) => `[ref${Math.floor(r() * 3)}]: https://example.com\n\nsee [ref0][]`,
  (r) => `---`,
];

function pick<T>(r: () => number, items: T[]): T {
  return items[Math.floor(r() * items.length)]!;
}

function corpusDoc(r: () => number): string {
  const n = 1 + Math.floor(r() * 6);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(pick(r, PIECES)(r));
  return parts.join("\n\n") + (r() < 0.5 ? "\n\n" : "");
}

function randomChunks(r: () => number, text: string): number[] {
  const cuts: number[] = [];
  let pos = 0;
  while (pos < text.length) {
    pos += 1 + Math.floor(r() * 30);
    if (pos < text.length) cuts.push(pos);
  }
  return cuts;
}

describe("CRLF (c): seeded property test over a markdown corpus", () => {
  const DOCS = 200;

  it("CRLF corpus: final snapshot equals finish() for random chunks", () => {
    const r = mulberry32(20260424);
    const failures: string[] = [];
    for (let d = 0; d < DOCS; d++) {
      const text = corpusDoc(r).replace(/\n/g, "\r\n");
      const cuts = randomChunks(r, text);
      const result = streamChunks(text, cuts) as { snap: unknown; finish: unknown };
      if (JSON.stringify(result.snap) !== JSON.stringify(result.finish)) failures.push(JSON.stringify(text));
    }
    expect(failures.length, `shortest failing doc: ${failures.sort((a, b) => a.length - b.length)[0] ?? "none"}`).toBe(0);
  });

  it("control: the same corpus with LF endings passes", () => {
    const r = mulberry32(20260424);
    for (let d = 0; d < DOCS; d++) {
      const text = corpusDoc(r);
      const cuts = randomChunks(r, text);
      expectSameAsFinish(streamChunks(text, cuts));
    }
  });
});
