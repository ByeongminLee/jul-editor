import { coreBlocks, coreInlines, coreMarks, coreRegistry, createRegistry, fromDoc, normalizeDoc } from "@jul-editor/core";
import type { Block, Store } from "@jul-editor/core";
import { describe, expect, it } from "vitest";
import { commentMark } from "../comments/mark.js";
import { transformLists } from "./transform.js";
import { validateWireOps } from "./validate.js";
import { applyWireOps, diffStores, sameStore } from "./wire.js";

const p = (id: string, text = "", children?: Block[]): Block => ({ id, type: "paragraph", props: {}, content: text ? [{ type: "text", text }] : [], ...(children ? { children } : {}) });
const mk = (...blocks: Block[]): Store => fromDoc(normalizeDoc({ version: 1, blocks }, coreRegistry), coreRegistry);
const roundTrip = (from: Store, to: Store): Store => applyWireOps(from, JSON.parse(JSON.stringify(diffStores(from, to))), coreRegistry).store;

describe("diffStores / applyWireOps round trip (JSON safe)", () => {
  const cases: Record<string, [Store, Store]> = {
    "typing in the middle": [mk(p("a", "hello")), mk(p("a", "heXXllo"))],
    "replace a run": [mk(p("a", "hello world")), mk(p("a", "hello there"))],
    "delete all text": [mk(p("a", "hello")), mk(p("a", ""))],
    "insert and remove blocks": [mk(p("a", "1"), p("b", "2"), p("c", "3")), mk(p("a", "1"), p("n", "new"), p("c", "3"))],
    "reorder": [mk(p("a"), p("b"), p("c"), p("d")), mk(p("d"), p("b"), p("a"), p("c"))],
    "nest and unnest": [mk(p("a"), p("b"), p("c")), mk(p("a", "", [p("b")]), p("c"))],
    "move a child out of a deleted parent": [mk(p("a", "", [p("b", "keep")]), p("c")), mk(p("c"), p("b", "keep"))],
    "added parent that adopts a survivor": [mk(p("a"), p("b")), mk(p("a"), p("w", "", [p("b")]))],
    "props and type": [mk(p("a", "t")), mk({ id: "a", type: "heading", props: { level: 2 }, content: [{ type: "text", text: "t" }] })],
    "a line of text becomes a block without content": [mk(p("a", "https://example.com")), mk({ id: "a", type: "divider", props: {} })],
    "whole doc replaced": [mk(p("a", "1")), mk(p("x", "9"), p("y", "8"))],
  };
  for (const [name, [from, to]] of Object.entries(cases)) {
    it(name, () => {
      expect(sameStore(roundTrip(from, to), to)).toBe(true);
    });
  }

  it("emits nothing for an unchanged store and minimal text atoms for typing", () => {
    const s = mk(p("a", "hello"));
    expect(diffStores(s, s)).toEqual([]);
    const ops = diffStores(s, mk(p("a", "heXXllo")));
    expect(ops).toEqual([{ type: "replaceContent", id: "a", from: 2, to: 2, inlines: [{ type: "text", text: "XX" }] }]);
  });

  it("skips an insert whose ids already exist (duplicate delivery)", () => {
    const from = mk(p("a"));
    const to = mk(p("a"), p("n", "x"));
    const ops = diffStores(from, to);
    const once = applyWireOps(from, ops, coreRegistry).store;
    const twice = applyWireOps(once, ops, coreRegistry).store;
    expect(sameStore(twice, to)).toBe(true);
  });
});

const image = (id: string): Block => ({ id, type: "image", props: { src: "https://example.org/a.png" } });
const table = (id: string): Block => ({ id, type: "table", props: {}, children: [
  { id: id + "r", type: "tableRow", props: {}, children: [{ ...p(id + "c", "cell"), type: "tableCell" }] },
] });

it("restores paragraphs, images and tables with moved or removed children", () => {
  const nested = mk(p("a", "text", [p("b", "child")]));
  for (const block of [image("a"), table("a")]) {
    for (const target of [mk(block, p("end")), mk(block, p("b", "child"))]) {
      for (const [from, to] of [[nested, target], [target, nested]] as const) {
        expect(validateWireOps(diffStores(from, to), { registry: coreRegistry }).ok).toBe(true);
        expect(sameStore(roundTrip(from, to), to)).toBe(true);
      }
    }
  }
});

it("restores a child reused as a table cell", () => {
  const nested = mk(p("a", "text", [p("ac", "child"), p("keep")]), p("tail"));
  const grid = mk(table("a"), p("keep"), p("tail"));
  expect(sameStore(roundTrip(nested, grid), grid)).toBe(true);
  expect(sameStore(roundTrip(grid, nested), nested)).toBe(true);
});

it("moves a surviving cell into a new table without padding the row", () => {
  const grid = table("b");
  grid.children![0]!.children!.push({ ...p("ac", "kept"), type: "tableCell" });
  grid.children!.push({ id: "r", type: "tableRow", props: {}, children: ["x", "y"].map((id) => ({ ...p(id), type: "tableCell" })) });
  const from = mk(table("a"), p("tail"));
  const to = mk(grid, p("tail"));
  expect(sameStore(roundTrip(from, to), to)).toBe(true);
});

it("round trips random document pairs", () => {
  let seed = 17;
  const random = (n: number) => Math.floor(((seed = (1664525 * seed + 1013904223) >>> 0) / 2 ** 32) * n);
  function document() {
    const roots: Block[] = [];
    const parents = [roots];
    const ids = [..."abcdefghi"];
    while (ids.length) {
      const id = ids.splice(random(ids.length), 1)[0]!;
      const list = parents[random(parents.length)]!;
      switch (random(6)) {
        case 0: break;
        case 1: list.push(image(id)); break;
        case 2: list.push(table(id)); break;
        case 3: list.push({ ...p(id, "code"), type: "codeBlock" }); break;
        default: {
          const children: Block[] = [];
          list.push(p(id, String(random(10)), children));
          parents.push(children);
        }
      }
    }
    return mk(...roots, p("tail"));
  }
  for (let i = 0; i < 200; i++) {
    const a = document();
    const b = document();
    expect(sameStore(roundTrip(a, b), b), "pair " + i).toBe(true);
  }
});

it("keeps emoji whole across JSON edits at UTF-16 offsets", () => {
  for (const [a, b] of [["😀", "😁"], ["😀", "🨀"], ["😀😁", "😁"], ["😀😁", "😀x😁"]] as const) {
    const from = mk(p("p", "a" + a + "b"));
    const to = mk(p("p", "a" + b + "b"));
    expect(JSON.stringify(diffStores(from, to))).not.toMatch(/\\ud[89a-f][0-9a-f]{2}/i);
    expect(sameStore(roundTrip(from, to), to)).toBe(true);
  }
});

const registry = createRegistry({ blocks: coreBlocks, inlines: coreInlines, marks: [...coreMarks, commentMark] });
const comment = { type: "comment", attrs: { threadId: "a" } };
const rich = (block: Block) => fromDoc(normalizeDoc({ version: 1, blocks: [block] }, registry), registry);
const typing = { type: "replaceContent" as const, id: "p", from: 2, to: 2, inlines: [{ type: "text", text: "Y" }] };

it("keeps typing and comments in place across text block types", () => {
  const content = [{ type: "text", text: "abcd", marks: [comment] }];
  let before = rich({ ...p("p"), content });
  for (const type of ["heading", "bulletListItem", "paragraph"]) {
    const after = rich({ ...p("p"), type, content });
    const ops = diffStores(before, after);
    expect(ops.map((op) => op.type)).toEqual(["setType"]);
    const [, remote] = transformLists(ops, [typing], true);
    expect(remote).toEqual([typing]);
    expect(sameStore(applyWireOps(before, ops, registry).store, after)).toBe(true);
    before = after;
  }
});

it("preserves comments, mentions and typing between distant edits", () => {
  const middle = [{ type: "text", text: "bc", marks: [comment] }, { type: "mention", attrs: { kind: "user", id: "u", label: "U" } }];
  const make = (a: string, d: string) => rich({ ...p("p"), content: [{ type: "text", text: a }, ...middle, { type: "text", text: d }] });
  const from = make("a", "d");
  const to = make("A", "D");
  const ops = diffStores(from, to);
  expect(ops).toHaveLength(4);
  const [local, remote] = transformLists(ops, [typing], true);
  expect(remote).toEqual([typing]);
  expect(applyWireOps(from, [typing, ...local], registry).store.records).toEqual(applyWireOps(to, [typing], registry).store.records);
  const long = "x".repeat(10000);
  expect(diffStores(make("a" + long, "d"), make("A" + long, "D"))).toHaveLength(2);
  expect(diffStores(make(long + "a", "d"), make(long + "A", "D"))).toHaveLength(4);
});

it("diffs bold across distinct links and stacked marks with linear key reads", () => {
  let reads = 0;
  const content = Array.from({ length: 100 }, (_, i) => ({
    type: "text", text: "link", marks: [
      { type: "link", get attrs() { reads++; return { href: "https://example.org/" + i }; } },
      { type: "textColor", attrs: { color: "red" } }, comment, { type: "comment", attrs: { threadId: "b" } },
    ],
  }));
  const before = fromDoc({ version: 1, blocks: [{ ...p("p"), content }] }, registry);
  const bold = { type: "setMark" as const, id: "p", from: 0, to: 400, mark: { type: "bold" }, add: true };
  const after = applyWireOps(before, [bold], registry).store;
  reads = 0;
  expect(diffStores(before, after)).toEqual([bold]);
  expect(reads).toBeLessThan(5 * content.length);
});

describe("converting a block with a mention to code", () => {
  const code = { type: "myCode", content: "code", children: "none", props: {}, toMarkdown: () => "", toHTML: () => "" } as never;
  const registry = createRegistry({ blocks: [...coreBlocks, code], inlines: coreInlines, marks: coreMarks });
  const from = fromDoc({ version: 1, blocks: [{ id: "a", type: "paragraph", props: {}, content: [
    { type: "mention", attrs: { kind: "page", id: "1", label: "Page" } }, { type: "text", text: "end", marks: [{ type: "bold" }] },
  ] }] }, registry);

  for (const blockType of ["codeBlock", "myCode"]) it(`keeps text typed at the same time (${blockType})`, () => {
    const to = applyWireOps(from, [{ type: "setType", id: "a", blockType, props: {} }], registry).store;
    const ops = diffStores(from, to);
    expect(sameStore(applyWireOps(from, ops, registry).store, to)).toBe(true);
    const typed = [{ type: "replaceContent" as const, id: "a", from: 4, to: 4, inlines: [{ type: "text", text: "!" }] }];
    const after = applyWireOps(from, ops, registry).store;
    const [rebased] = transformLists(typed, ops, false);
    expect(applyWireOps(after, rebased, registry).store.records.get("a")!.content).toEqual([{ type: "text", text: "@Pageend!" }]);
    expect(sameStore(applyWireOps(to, diffStores(to, from), registry).store, from)).toBe(true);
  });
});
