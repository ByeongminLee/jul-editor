import { createRegistry } from "./schema.js";
import { attachmentBlock } from "./attachment.js";
import { describe, expect, it } from "vitest";
import { coreRegistry } from "./builtins.js";
import { validateDoc } from "./validate.js";
import type { Doc } from "./types.js";

const r = coreRegistry;

function doc(blocks: Doc["blocks"]): Doc {
  return { version: 1, blocks };
}

describe("validateDoc", () => {
  it("reports no issues for a well-formed doc", () => {
    const d = doc([{ id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "hi" }] }]);
    expect(validateDoc(d, r)).toEqual([]);
  });

  it("catches unknown mark", () => {
    const d = doc([
      { id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "hi", marks: [{ type: "glow" }] }] },
    ]);
    const issues = validateDoc(d, r);
    expect(issues.some((i) => i.kind === "unknown-mark")).toBe(true);
  });

  it("catches disallowed child type", () => {
    const d = doc([
      { id: "t1", type: "table", props: {}, children: [{ id: "p1", type: "paragraph", props: {}, content: [] }] },
    ]);
    const issues = validateDoc(d, r);
    expect(issues.some((i) => i.kind === "disallowed-child")).toBe(true);
  });

  it("catches parent violation", () => {
    const d = doc([{ id: "row1", type: "tableRow", props: {}, children: [] }]);
    const issues = validateDoc(d, r);
    expect(issues.some((i) => i.kind === "parent-violation")).toBe(true);
  });

  it("catches content on a none-content block", () => {
    const d = doc([{ id: "d1", type: "divider", props: {}, content: [{ type: "text", text: "oops" }] } as any]);
    const issues = validateDoc(d, r);
    expect(issues.some((i) => i.kind === "content-on-none")).toBe(true);
  });

  it("catches missing id", () => {
    const d = doc([{ id: "", type: "paragraph", props: {}, content: [] }]);
    const issues = validateDoc(d, r);
    expect(issues.some((i) => i.kind === "missing-id")).toBe(true);
  });

  it("catches duplicate id", () => {
    const d = doc([
      { id: "a", type: "paragraph", props: {}, content: [] },
      { id: "a", type: "paragraph", props: {}, content: [] },
    ]);
    const issues = validateDoc(d, r);
    expect(issues.some((i) => i.kind === "duplicate-id")).toBe(true);
  });

  it("doesn't choke on unregistered block types", () => {
    const d = doc([{ id: "x1", type: "notARealType", props: {}, content: [] } as any]);
    expect(() => validateDoc(d, r)).not.toThrow();
  });
});

it("checks registered types and URLs recursively only in strict mode", () => {
  const registry = createRegistry({
    blocks: [...r.blocks.values(), attachmentBlock, { ...r.blocks.get("paragraph")!, type: "custom" }],
    inlines: [...r.inlines.values(), { type: "chip" }], marks: [...r.marks.values()],
  });
  const png = "data:image/png;base64,aGVsbG8=";
  const input = doc([
    { id: "p", type: "custom", props: {}, content: [{ type: "chip" }], children: [
      { id: "x", type: "other", props: {} },
      { id: "i", type: "image", props: { src: "javascript:x" } },
      { id: "a", type: "attachment", props: { src: png } },
      { id: "e", type: "embed", props: { url: "data:text/html,x" } },
      { id: "ok", type: "image", props: { src: png } },
    ] },
    { id: "t", type: "table", props: {}, children: [{ id: "r", type: "tableRow", props: {}, children: [
      { id: "c", type: "tableCell", props: {}, content: [{ type: "other" },
        { type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:x" } }] }] },
    ] }] },
  ]);
  expect(validateDoc(input, registry)).toEqual([]);
  expect(validateDoc(input, registry, { strict: true }).map(i => [i.kind, i.blockId])).toEqual([
    ["unknown-block", "x"], ["unsafe-url", "i"], ["unsafe-url", "a"], ["unsafe-url", "e"],
    ["unknown-inline", "c"], ["unsafe-url", "c"],
  ]);
});

it("reports malformed JSON without throwing", () => {
  const p = { id: "p", type: "paragraph", props: {} };
  const invalidInlines = [
    null, {}, { type: "text" }, { type: "text", text: 1 }, { type: "text", text: "x", marks: {} },
    { type: "text", text: "x", marks: [null] }, { type: "text", text: "x", marks: [{ type: "link", attrs: {} }] },
    { type: "mention" }, { type: "mention", attrs: { label: "Sam", id: "x" } },
    { type: "mention", attrs: { label: 1, id: "x", kind: "user" } },
  ];
  const invalidBlocks = [
    null, { ...p, id: 1 }, { ...p, type: null }, { ...p, props: [] },
    { ...p, children: {} }, { ...p, children: [null] }, { ...p, content: "x" },
    ...invalidInlines.map(inline => ({ ...p, content: [inline] })),
  ];
  for (const input of [null, {}, { version: 1, blocks: {} }, ...invalidBlocks.map(block => ({ version: 1, blocks: [block] }))]) {
    expect(validateDoc(input, r), JSON.stringify(input)).not.toEqual([]);
  }
  for (const version of [null, -1, 1.5, "0", Infinity]) {
    expect(validateDoc({ version, blocks: [] }, r)).toMatchObject([{ kind: "invalid-version" }]);
  }
  expect(validateDoc({ version: 0, blocks: [p] }, r)).toEqual([]);
  // What normalizeDoc fills in or a newer editor wrote still opens
  expect(validateDoc({ version: 2, blocks: [{ id: "p", type: "paragraph" }] }, r)).toEqual([]);
  expect(validateDoc({ blocks: [p] }, r)).toEqual([]);
});

it("still checks the children of a block without an id", () => {
  const child = { id: "c", type: "paragraph", props: {}, content: [{ type: "text", text: "x", marks: [{ type: "nope" }] }] };
  const kinds = validateDoc({ version: 1, blocks: [{ type: "paragraph", props: {}, children: [child] }] }, coreRegistry).map((i) => i.kind);
  expect(kinds).toEqual(["missing-id", "unknown-mark"]);
});
