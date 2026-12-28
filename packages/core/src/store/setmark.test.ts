import { describe, expect, it } from "vitest";
import { r, storeFrom } from "./test-helpers.js";
import { applyOp } from "./ops.js";
import { createTransaction } from "./transaction.js";
import { toDoc } from "./store.js";
import type { Mark } from "../model/types.js";
import type { Store } from "./types.js";

const bold = { type: "bold" };
const link = (href: string) => ({ type: "link", attrs: { href } });
const runs = (s: Store, id = "p") => (s.records.get(id)?.content ?? []);
const doc = (s: Store) => JSON.stringify(toDoc(s, 1, new WeakMap()));

describe("setMark op", () => {
  it("adds a mark to a range without changing the text", () => {
    const s = storeFrom([{ id: "p", type: "paragraph", props: {}, content: [{ type: "text", text: "hello world" }] }]);
    const fwd = applyOp(s, { type: "setMark", id: "p", from: 6, to: 11, mark: bold, add: true }, r);
    expect(runs(fwd.store)).toEqual([{ type: "text", text: "hello " }, { type: "text", text: "world", marks: [bold] }]);
    expect(fwd.changedIds).toEqual(new Set(["p"]));
    expect(fwd.inverse).toEqual({ type: "setMark", id: "p", from: 6, to: 11, mark: bold, add: false });
  });

  it("undo of a uniform range restores the exact earlier marks", () => {
    const s = storeFrom([{ id: "p", type: "paragraph", props: {}, content: [{ type: "text", text: "abcdef", marks: [link("https://a.example")] }] }]);
    const fwd = applyOp(s, { type: "setMark", id: "p", from: 2, to: 4, mark: bold, add: true }, r);
    const back = applyOp(fwd.store, fwd.inverse, r);
    expect(doc(back.store)).toBe(doc(s));
  });

  it("a mixed range is undone exactly by restoring its old runs", () => {
    const s = storeFrom([{ id: "p", type: "paragraph", props: {}, content: [{ type: "text", text: "abcd", marks: [bold] }, { type: "text", text: "efgh" }] }]);
    const fwd = applyOp(s, { type: "setMark", id: "p", from: 2, to: 6, mark: bold, add: false }, r);
    expect(runs(fwd.store).map((i) => (i as { text: string }).text).join("")).toBe("abcdefgh");
    const back = applyOp(fwd.store, fwd.inverse, r);
    expect(doc(back.store)).toBe(doc(s));
  });

  it("is a no-op when nothing would change, and for an out-of-range or unknown mark", () => {
    const s = storeFrom([{ id: "p", type: "paragraph", props: {}, content: [{ type: "text", text: "abc", marks: [bold] }] }]);
    expect(applyOp(s, { type: "setMark", id: "p", from: 0, to: 3, mark: bold, add: true }, r).store).toBe(s);
    expect(applyOp(s, { type: "setMark", id: "p", from: 0, to: 9, mark: bold, add: true }, r).store).toBe(s);
    expect(applyOp(s, { type: "setMark", id: "p", from: 0, to: 3, mark: { type: "evil" }, add: true }, r).store).toBe(s);
    expect(applyOp(s, { type: "setMark", id: "zz", from: 0, to: 1, mark: bold, add: true }, r).store).toBe(s);
  });
});

describe("Transaction.setMark", () => {
  const start = () => ({ store: storeFrom([{ id: "p", type: "paragraph", props: {}, content: [{ type: "text", text: "hello world" }] }]), selection: null });

  it("chains, applies the given direction, and its inverse restores the document", () => {
    const s = start();
    const { state, changedIds, inverseOps } = createTransaction(s, r).setMark("p", 0, 11, bold, true).setMark("p", 0, 6, bold, false).commit();
    expect(runs(state.store)).toEqual([{ type: "text", text: "hello " }, { type: "text", text: "world", marks: [bold] }]);
    expect(changedIds).toEqual(new Set(["p"]));
    expect(doc(inverseOps.reduce((acc, op) => applyOp(acc, op, r).store, state.store))).toBe(doc(s.store));
  });

  it("clamps the end to the text, like replaceContent", () => {
    const { state } = createTransaction(start(), r).setMark("p", 6, 99, bold, true).commit();
    expect(runs(state.store)[1]).toEqual({ type: "text", text: "world", marks: [bold] });
  });
});

it("uses normalized marks for equality and undo", () => {
  const s = storeFrom([{ id: "p", type: "paragraph", props: {}, content: [{ type: "text", text: "ab" }] }]);
  const marks: Mark[] = [link("/a b"), { type: "fontFamily", attrs: { family: "Arial, serif" } }, { type: "fontSize", attrs: { size: 14 } }];
  for (const mark of marks) {
    const op = { type: "setMark", id: "p", from: 0, to: 1, mark, add: true } as const;
    const fwd = applyOp(s, op, r);
    expect(fwd.store).not.toBe(s);
    expect(doc(applyOp(fwd.store, fwd.inverse, r).store)).toBe(doc(s));
    expect(applyOp(fwd.store, op, r).store).toBe(fwd.store);
    const mixed = applyOp(fwd.store, { ...op, to: 2 }, r);
    expect(doc(applyOp(mixed.store, mixed.inverse, r).store)).toBe(doc(fwd.store));
  }
  expect(applyOp(s, { type: "setMark", id: "p", from: 0, to: 1, mark: link("javascript:x"), add: true }, r).store).toBe(s);
});
