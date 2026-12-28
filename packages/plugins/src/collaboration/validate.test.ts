import { coreRegistry } from "@jul-editor/core";
import type { Block } from "@jul-editor/core";
import { describe, expect, it } from "vitest";
import { validateWireOps } from "./validate.js";
import type { WireOp } from "./types.js";

const para = (id: string, text = ""): Block => ({ id, type: "paragraph", props: {}, content: text ? [{ type: "text", text }] : [] });
const insert = (block: Block): WireOp => ({ type: "insertBlock", parentId: null, after: null, before: null, block });
const check = (ops: unknown, limits?: Parameters<typeof validateWireOps>[1]["limits"]) => validateWireOps(ops, { registry: coreRegistry, limits });

describe("validateWireOps: accepts well formed batches", () => {
  it("accepts every op kind a client can send", () => {
    const ops: WireOp[] = [
      insert(para("a", "hi")),
      { type: "moveBlock", id: "a", newParentId: null, after: null, before: null },
      { type: "setProps", id: "a", patch: { textAlign: "center" }, unset: ["textColor"] },
      { type: "setType", id: "a", blockType: "heading", props: { level: 2 } },
      { type: "replaceContent", id: "a", from: 0, to: 0, inlines: [{ type: "text", text: "x", marks: [{ type: "bold" }] }] },
      { type: "replaceContent", id: "a", from: 0, to: 1, inlines: [] },
      { type: "replaceBlock", id: "a", block: para("a", "new") },
      { type: "removeBlock", id: "a" },
    ];
    expect(check(ops)).toEqual({ ok: true, ops });
  });

  it("accepts safe link, image and embed URLs", () => {
    const ops: WireOp[] = [
      { type: "replaceContent", id: "a", from: 0, to: 0, inlines: [{ type: "text", text: "t", marks: [{ type: "link", attrs: { href: "https://example.com/x" } }] }] },
      { type: "replaceContent", id: "a", from: 0, to: 0, inlines: [{ type: "text", text: "t", marks: [{ type: "link", attrs: { href: "mailto:a@b.co" } }] }] },
      { type: "replaceContent", id: "a", from: 0, to: 0, inlines: [{ type: "text", text: "t", marks: [{ type: "link", attrs: { href: "/relative/path" } }] }] },
      insert({ id: "img", type: "image", props: { src: "data:image/png;base64,iVBORw0KGgo=" } }),
      insert({ id: "img2", type: "image", props: { src: "https://example.com/a.png" } }),
      insert({ id: "emb", type: "embed", props: { url: "https://www.youtube.com/watch?v=abcdefghijk" } }),
    ];
    expect(check(ops).ok).toBe(true);
  });
});

describe("validateWireOps: unknown types are refused", () => {
  it("refuses an unknown block type in insertBlock", () => {
    const r = check([insert({ id: "e", type: "evil", props: {} })]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("unknown-block");
  });

  it("refuses an unknown block nested under a known block", () => {
    const r = check([insert({ id: "p", type: "paragraph", props: {}, content: [], children: [{ id: "e", type: "evil", props: {} }] })]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("unknown-block");
  });

  it("refuses an unknown block inside a table cell", () => {
    const cell: Block = { id: "c", type: "tableCell", props: {}, content: [], children: [{ id: "e", type: "evil", props: {} }] };
    const r = check([insert({ id: "t", type: "table", props: {}, children: [{ id: "r", type: "tableRow", props: {}, children: [cell] }] })]);
    expect(r.ok).toBe(false);
  });

  it("refuses an unknown block type in replaceBlock and setType", () => {
    expect(check([{ type: "replaceBlock", id: "a", block: { id: "a", type: "evil", props: {} } }]).ok).toBe(false);
    expect(check([{ type: "setType", id: "a", blockType: "evil" }]).ok).toBe(false);
  });

  it("refuses an unknown mark, both in a replaceContent and inside an inserted block", () => {
    const inlines = [{ type: "text" as const, text: "x", marks: [{ type: "evilMark" }] }];
    const r1 = check([{ type: "replaceContent", id: "a", from: 0, to: 0, inlines }]);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.error.code).toBe("unknown-mark");
    expect(check([insert({ id: "p", type: "paragraph", props: {}, content: inlines })]).ok).toBe(false);
  });

  it("refuses an unknown inline type", () => {
    expect(check([{ type: "replaceContent", id: "a", from: 0, to: 0, inlines: [{ type: "evilInline" } as never] }]).ok).toBe(false);
  });
});

describe("validateWireOps: dangerous URLs are refused", () => {
  const badHrefs = [
    "javascript:alert(1)",
    "  JaVaScRiPt:alert(1)",
    "java\tscript:alert(1)",
    "&#106;avascript:alert(1)",
    "vbscript:msgbox(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "file:///etc/passwd",
  ];
  for (const href of badHrefs) {
    it(`refuses link href ${JSON.stringify(href)}`, () => {
      const r = check([{ type: "replaceContent", id: "a", from: 0, to: 0, inlines: [{ type: "text", text: "t", marks: [{ type: "link", attrs: { href } }] }] }]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("unsafe-url");
    });
  }

  it("refuses dangerous image sources, including an SVG data URL", () => {
    for (const src of ["javascript:alert(1)", "data:text/html,<script>1</script>", "data:image/svg+xml;base64,PHN2Zy8+", "file:///x.png"]) {
      const r = check([insert({ id: "img", type: "image", props: { src } })]);
      expect(r.ok, src).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("unsafe-url");
    }
  });

  it("refuses dangerous embed URLs", () => {
    const r = check([insert({ id: "emb", type: "embed", props: { url: "javascript:alert(1)" } })]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("unsafe-url");
  });

  it("refuses dangerous URLs set through setProps and inside a replaced block", () => {
    expect(check([{ type: "setProps", id: "img", patch: { src: "javascript:alert(1)" } }]).ok).toBe(false);
    expect(check([{ type: "setProps", id: "emb", patch: { url: "data:text/html,x" } }]).ok).toBe(false);
    expect(check([{ type: "replaceBlock", id: "img", block: { id: "img", type: "image", props: { src: "javascript:x" } } }]).ok).toBe(false);
  });
});

describe("validateWireOps: limits and shapes", () => {
  it("refuses a batch with too many ops", () => {
    const r = check([{ type: "removeBlock", id: "a" }, { type: "removeBlock", id: "b" }, { type: "removeBlock", id: "c" }], { maxOps: 2 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("too-many-ops");
  });

  it("refuses too many blocks in one batch, counting nested children", () => {
    const big: Block = { id: "p", type: "paragraph", props: {}, content: [], children: [para("c1"), para("c2"), para("c3")] };
    const r = check([insert(big)], { maxBlocks: 3 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("too-many-blocks");
  });

  it("refuses blocks nested deeper than maxDepth", () => {
    let deep: Block = para("leaf");
    for (let i = 0; i < 5; i++) deep = { id: `n${i}`, type: "quote", props: {}, content: [], children: [deep] };
    const r = check([insert(deep)], { maxDepth: 3 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("too-deep");
  });

  it("refuses children under a block that allows none, and content on a void block", () => {
    expect(check([insert({ id: "d", type: "divider", props: {}, content: [] })]).ok).toBe(false);
    expect(check([insert({ id: "i", type: "image", props: {}, children: [para("x")] })]).ok).toBe(false);
  });

  it("refuses malformed shapes without throwing", () => {
    const junk: unknown[] = [
      null,
      5,
      "ops",
      {},
      [null],
      [42],
      [{ type: "teleport" }],
      [{ type: "removeBlock" }],
      [{ type: "removeBlock", id: 7 }],
      [{ type: "replaceContent", id: "a", from: 3, to: 1, inlines: [] }],
      [{ type: "replaceContent", id: "a", from: -1, to: 0, inlines: [] }],
      [{ type: "replaceContent", id: "a", from: 0, to: 0, inlines: "x" }],
      [{ type: "setProps", id: "a", patch: [] }],
      [{ type: "insertBlock", parentId: null, after: null, before: null, block: { id: "", type: "paragraph", props: {} } }],
      [{ type: "setProps", id: "a", patch: { fn: () => 1 } }],
    ];
    for (const ops of junk) {
      const r = check(ops);
      expect(r.ok, JSON.stringify(ops)).toBe(false);
    }
  });

  it("never throws on hostile input (throwing getters, cycles)", () => {
    const hostile = {
      get type() {
        throw new Error("boom");
      },
    };
    const cyclic: Record<string, unknown> = { type: "removeBlock", id: "a" };
    cyclic.self = cyclic;
    expect(() => check([hostile])).not.toThrow();
    expect(check([hostile]).ok).toBe(false);
    expect(() => check([cyclic])).not.toThrow();
  });
});
