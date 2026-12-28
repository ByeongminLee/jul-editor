// setMark against text typing, in both arrival orders at the authority, plus
// the diff that turns a mark-only change into setMark ops.
import { coreRegistry, fromDoc, toDoc } from "@jul-editor/core";
import type { Doc, Store, TextInline } from "@jul-editor/core";
import type { WireOp } from "./types.js";
import { describe, expect, it } from "vitest";
import { createAuthority } from "./authority.js";
import { transformLists } from "./transform.js";
import { diffStores, applyWireOps } from "./wire.js";
import { validateWireOps } from "./validate.js";

const r = coreRegistry;
const doc: Doc = { version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [{ type: "text", text: "hello world" }] }] };
const bold = { type: "bold" };
const mark = (from: number, to: number): WireOp => ({ type: "setMark", id: "p", from, to, mark: bold, add: true });
const typed = (at: number, s: string): WireOp => ({ type: "replaceContent", id: "p", from: at, to: at, inlines: [{ type: "text", text: s }] });

/** "1" for each character carrying the mark, "0" otherwise. */
function marked(store: Store): string {
  let out = "";
  for (const inl of store.records.get("p")?.content ?? []) {
    const t = inl as TextInline;
    for (let i = 0; i < t.text.length; i++) out += (t.marks ?? []).some((m) => m.type === "bold") ? "1" : "0";
  }
  return out;
}
const textOf = (store: Store): string => (store.records.get("p")?.content ?? []).map((i) => (i as TextInline).text).join("");

/** Submits `a` and `b` (both based on version 0) in the given order and returns the final store. */
function sequence(first: WireOp[], second: WireOp[]): Store {
  const auth = createAuthority({ registry: r, doc });
  auth.submit("x", 0, 1, first);
  auth.submit("y", 0, 2, second);
  return auth.getStore();
}

describe("setMark rule for concurrent typing", () => {
  const cases: [string, number][] = [
    ["strictly inside the range", 8],
    ["at the left edge", 6],
    ["at the right edge", 11],
    ["before the range", 2],
  ];
  for (const [name, at] of cases) {
    it(`typing ${name} gets the same marks in both arrival orders`, () => {
      const typing = [typed(at, "X")];
      const commenting = [mark(6, 11)];
      const markFirst = sequence(commenting, typing);
      const typeFirst = sequence(typing, commenting);
      expect(textOf(markFirst)).toBe(textOf(typeFirst));
      expect(marked(markFirst)).toBe(marked(typeFirst));
      // the typed character is marked exactly when it lands strictly inside the range
      const inside = at > 6 && at < 11;
      expect(marked(markFirst)[at] === "1").toBe(inside);
    });
  }

  it("the commented text keeps its span when someone types inside it (sequenced after the mark)", () => {
    const store = sequence([mark(6, 11)], [typed(8, "X")]);
    expect(textOf(store)).toBe("hello woXrld");
    expect(marked(store)).toBe("000000" + "1".repeat(6));
  });

  it("a mark-only change is diffed into setMark ops, not a delete and reinsert", () => {
    const before = fromDoc(doc, r);
    const after = applyWireOps(before, [mark(0, 5)], r).store;
    const ops = diffStores(before, after);
    expect(ops).toEqual([{ type: "setMark", id: "p", from: 0, to: 5, mark: bold, add: true }]);
    const back = applyWireOps(after, [{ ...ops[0]!, add: false } as WireOp], r).store;
    expect(JSON.stringify(toDoc(back))).toBe(JSON.stringify(toDoc(before)));
  });

  it("transform: a setMark cut by a concurrent delete keeps only what survives", () => {
    const [a] = transformLists([mark(2, 9)], [{ type: "replaceContent", id: "p", from: 0, to: 4, inlines: [] }], false);
    expect(a).toEqual([{ type: "setMark", id: "p", from: 0, to: 5, mark: bold, add: true }]);
  });

  it("validate: refuses unknown marks, bad ranges and unsafe link URLs", () => {
    expect(validateWireOps([mark(0, 3)], { registry: r }).ok).toBe(true);
    expect(validateWireOps([{ ...mark(0, 3), mark: { type: "evil" } }], { registry: r }).ok).toBe(false);
    expect(validateWireOps([mark(4, 2)], { registry: r }).ok).toBe(false);
    const link = { type: "setMark", id: "p", from: 0, to: 2, mark: { type: "link", attrs: { href: "javascript:alert(1)" } }, add: true };
    expect(validateWireOps([link], { registry: r })).toMatchObject({ ok: false, error: { code: "unsafe-url" } });
  });
});
