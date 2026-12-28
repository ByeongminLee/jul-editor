import { expect, it } from "vitest";
import { fromMarkdown } from "./from-markdown.js";

it('round-trips a large embedded raster image', () => {
  const src = 'data:image/png;base64,' + 'A'.repeat(10 * 1024 * 1024);
  const result = fromMarkdown(`![large](${src})`);
  expect(result.doc.blocks[0]?.props.src).toBe(src);
});

it('preserves literal data URLs while rejecting them as links', () => {
  const src = 'data:image/png;base64,aGVsbG8=';
  const result = fromMarkdown(`literal ${src}\n\n\`\`\`\n${src}\n\`\`\`\n\n[unsafe](${src})`);
  expect(JSON.stringify(result.doc)).toContain(src);
  const link = result.doc.blocks.at(-1)?.content?.[0];
  expect(JSON.stringify(link)).not.toContain('"link"');
});

it("bounds repeated inline starts", () => {
  for (const [part, count] of [["<", 4000], ["a < b ", 667], ["<a ", 1500], ["[a](<", 750]] as const) {
    for (const scale of [1, 2, 4]) {
      const input = part.repeat(count * scale);
      const start = performance.now();
      fromMarkdown(input);
      expect(performance.now() - start, part + input.length).toBeLessThan(1000);
    }
  }
});

it("keeps long unmatched brackets literal alongside links", () => {
  const text = "[".repeat(196608);
  const start = performance.now();
  const { doc } = fromMarkdown(text + " [link](/x)\n\n![alt](/i)\n\n[ref][id]\n\n[id]: /y");
  expect(performance.now() - start).toBeLessThan(1000);
  expect(doc.blocks[0]!.content).toEqual([
    { type: "text", text: text + " " },
    { type: "text", text: "link", marks: [{ type: "link", attrs: { href: "/x" } }] },
  ]);
  expect(doc.blocks[1]!.type).toBe("image");
  expect(doc.blocks[2]!.content).toEqual([{ type: "text", text: "ref", marks: [{ type: "link", attrs: { href: "/y" } }] }]);
});

it("keeps long prose and sparse emphasis lossless", () => {
  const text = "a".repeat(3001);
  expect(fromMarkdown(text).lossy).toEqual([]);
  expect(fromMarkdown("**word** ".repeat(400)).lossy).toEqual([]);
  const { doc, lossy } = fromMarkdown(text + " **B**");
  expect(lossy).toEqual([]);
  expect(doc.blocks[0]!.content?.at(-1)).toEqual({ type: "text", text: "B", marks: [{ type: "bold" }] });
});

it("respects fence character, length and closing syntax", () => {
  for (const fence of ["````", "~~~~"]) {
    const body = [">".repeat(65), "```", "~~~~ extra", "*a ".repeat(2000)].join("\n");
    const { doc, lossy } = fromMarkdown([fence, body, fence].join("\n"));
    expect(lossy).toEqual([]);
    expect(doc.blocks[0]!.content).toEqual([{ type: "text", text: body }]);
  }
});

it("still caps deep quotes and dense emphasis", () => {
  expect(fromMarkdown(">".repeat(2000) + " x").lossy.some(l => l.reason === "depth-limit")).toBe(true);
  const start = performance.now();
  expect(fromMarkdown("*a ".repeat(10000)).lossy.some(l => l.reason === "hostile-input-capped")).toBe(true);
  expect(performance.now() - start).toBeLessThan(1000);
});

it("reads a run of backticks whole, not from its second character", () => {
  const { doc } = fromMarkdown("a](```\n`b");
  expect(doc.blocks[0]!.content).toEqual([{ type: "text", text: "a](```\n`b" }]);
});
