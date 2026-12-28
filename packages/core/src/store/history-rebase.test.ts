import { describe, expect, it, vi } from "vitest";
import type { Block } from "../model/types.js";
import { applyOp } from "./ops.js";
import { createHistory } from "./history.js";
import type { PushOptions } from "./history.js";
import { para, r, storeFrom } from "./test-helpers.js";
import { tableGrid } from "./table.js";
import { createTransaction } from "./transaction.js";
import type { Transaction } from "./transaction.js";
import type { EditorState, Op } from "./types.js";

const bold = { type: "bold" };

/** A history with a document, driven the way editor.ts drives it. */
function session(...blocks: Block[]) {
  const history = createHistory();
  let state: EditorState = { store: storeFrom(blocks), selection: null };
  const text = (id: string) => (state.store.records.get(id)?.content ?? []).map((i) => (i as { text: string }).text).join("");
  return {
    history,
    text,
    marked: (id: string) => (state.store.records.get(id)?.content ?? []).filter((i) => (i as { marks?: unknown[] }).marks).map((i) => (i as { text: string }).text),
    get store() {
      return state.store;
    },
    get selection() {
      return state.selection;
    },
    local(build: (tx: Transaction) => Transaction, opts?: PushOptions) {
      const before = state;
      const result = build(createTransaction(before, r)).commit();
      state = result.state;
      history.push({ before, after: state, changedIds: result.changedIds, inverseOps: result.inverseOps }, opts);
    },
    remote(...ops: Op[]) {
      const steps = ops.map((op) => {
        const before = state.store;
        state = { ...state, store: applyOp(before, op, r).store };
        return { op, before, after: state.store };
      });
      history.rebase(steps);
    },
    undo() {
      state = history.undo(state.store)?.state ?? state;
    },
    redo() {
      state = history.redo(state.store)?.state ?? state;
    },
  };
}

const del = (id: string, from: number, to: number): Op => ({ type: "replaceContent", id, from, to, inlines: [] });
const ins = (id: string, at: number, text: string): Op => ({ type: "replaceContent", id, from: at, to: at, inlines: [{ type: "text", text }] });

describe("undo and redo around remote text edits", () => {
  it("a remote deletion after my insertion removes the same words after an undo", () => {
    const s = session(para("a", "keep DELETE rest of text"));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 0 }, "12345 "));
    s.remote(del("a", 11, 18));
    expect(s.text("a")).toBe("12345 keep rest of text");
    s.undo();
    expect(s.text("a")).toBe("keep rest of text");
    s.redo();
    expect(s.text("a")).toBe("12345 keep rest of text");
  });

  it("a remote mark stays on its words, at any depth and across a redo with new remote edits", () => {
    const s = session(para("a", "one two three"));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 0 }, "AA "));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 3 }, "BB "));
    s.remote({ type: "setMark", id: "a", from: 10, to: 13, mark: bold, add: true });
    s.undo();
    expect(s.marked("a")).toEqual(["two"]);
    s.undo();
    expect([s.text("a"), s.marked("a")]).toEqual(["one two three", ["two"]]);
    s.remote(ins("a", 0, "> "));
    s.redo();
    s.redo();
    expect([s.text("a"), s.marked("a")]).toEqual(["> AA BB one two three", ["two"]]);
  });

  it("typing that merges into one step keeps remote edits made between the keystrokes", () => {
    vi.useFakeTimers();
    const s = session(para("a", "base DELETE end"));
    const typing = { blockId: "a", mergeable: true };
    s.local((tx) => tx.insertText({ blockId: "a", offset: 0 }, "x"), typing);
    s.remote(del("a", 6, 13));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 1 }, "y"), typing);
    s.remote(ins("a", s.text("a").length, "!"));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 2 }, "z"), typing);
    vi.useRealTimers();
    expect(s.text("a")).toBe("xyzbase end!");
    s.undo();
    expect(s.text("a")).toBe("base end!");
    s.undo();
    expect(s.text("a")).toBe("base end!"); // it was one step
    s.redo();
    expect(s.text("a")).toBe("xyzbase end!");
  });
});

describe("a remote edit that overlaps the undone edit", () => {
  it("text typed inside my insertion stays when the insertion goes", () => {
    const s = session(para("a", "ab"));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 1 }, "[mine]"));
    s.remote(ins("a", 4, "theirs"));
    s.undo();
    expect(s.text("a")).toBe("atheirsb");
  });

  it("text I deleted comes back even when everything around it was deleted", () => {
    const s = session(para("a", "one two three"));
    s.local((tx) => tx.replaceContent("a", 4, 8, []));
    s.remote(del("a", 0, 9));
    s.undo();
    expect(s.text("a")).toBe("two ");
  });

  it("text a collaborator deleted out of my insertion is not deleted twice", () => {
    const s = session(para("a", "ab"));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 1 }, "12345"));
    s.remote(del("a", 0, 3));
    s.undo();
    expect(s.text("a")).toBe("b");
  });

  it("a block I inserted stays when it holds their text, without mine", () => {
    const s = session(para("a", "ab"));
    s.local((tx) => tx.insertBlock(null, 1, para("n", "mine")));
    s.remote(ins("n", 2, "THEIRS"));
    s.undo();
    expect(s.store.rootIds).toEqual(["a", "n"]);
    expect(s.text("n")).toBe("THEIRS");
  });

  it("a prop we both changed keeps their value, the others go back", () => {
    const s = session(para("a", "x"));
    s.local((tx) => tx.setProps("a", { textAlign: "center", backgroundColor: "red" }));
    s.remote({ type: "setProps", id: "a", patch: { textAlign: "right" } });
    s.undo();
    expect(s.store.records.get("a")!.props).toEqual({ textAlign: "right" });
  });
});

describe("remote edits in blocks my edit split, merged, moved or converted", () => {
  it("undoing a split carries text and marks from the new block back", () => {
    const s = session(para("a", "hello world again"));
    s.local((tx) => tx.splitBlock({ blockId: "a", offset: 5 }));
    const back = s.store.rootIds[1]!;
    s.remote(ins(back, 6, "!"), del(back, 7, 13), { type: "setMark", id: back, from: 1, to: 6, mark: bold, add: true }, ins("a", 0, ">"));
    s.undo();
    expect(s.store.rootIds).toEqual(["a"]);
    expect([s.text("a"), s.marked("a")]).toEqual([">hello world!", ["world"]]);
    s.redo();
    expect(s.store.rootIds).toEqual(["a", back]);
    expect([s.text("a"), s.text(back)]).toEqual([">hello", " world!"]);
  });

  it("undoing a merge puts text typed in the merged half back in its own block", () => {
    const s = session(para("a", "hello"), para("b", "world"));
    s.local((tx) => tx.mergeBackward("b"));
    s.remote(ins("a", 7, "XX"), ins("a", 0, "Y"));
    expect(s.text("a")).toBe("YhellowoXXrld");
    s.undo();
    expect([s.text("a"), s.text("b")]).toEqual(["Yhello", "woXXrld"]);
  });

  it("undoing my typing after a collaborator split the block removes it from their new block", () => {
    const s = session(para("a", "hello world"));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 11 }, " mine"));
    s.remote({ type: "insertBlock", parentId: null, index: 1, block: para("n", " world mine") }, del("a", 5, 16));
    s.undo();
    expect([s.text("a"), s.text("n")]).toEqual(["hello", " world"]);
  });

  it("undoing a type change keeps remote text, and their later type wins", () => {
    const s = session(para("a", "title"));
    s.local((tx) => tx.setType("a", "heading", { level: 2 }));
    s.remote(ins("a", 5, "!"));
    s.undo();
    expect([s.store.records.get("a")!.type, s.store.records.get("a")!.props, s.text("a")]).toEqual(["paragraph", {}, "title!"]);
    s.redo();
    s.remote({ type: "setType", id: "a", blockType: "quote", props: {} });
    s.undo();
    expect([s.store.records.get("a")!.type, s.text("a")]).toEqual(["quote", "title!"]);
  });

  it("sibling positions follow the neighbours, not the index", () => {
    const s = session(para("a"), para("b"), para("c"), para("d"));
    s.local((tx) => tx.removeBlock("a"));
    s.remote({ type: "moveBlock", id: "d", newParentId: null, index: 0 }, { type: "insertBlock", parentId: null, index: 2, block: para("n") });
    expect(s.store.rootIds).toEqual(["d", "b", "n", "c"]);
    s.undo();
    expect(s.store.rootIds).toEqual(["d", "a", "b", "n", "c"]);
    s.local((tx) => tx.moveBlock("c", null, 0));
    s.remote({ type: "removeBlock", id: "d" }, { type: "insertBlock", parentId: null, index: 4, block: para("m") });
    s.undo();
    expect(s.store.rootIds).toEqual(["a", "b", "n", "c", "m"]);
  });

  it("a restored block shows the edits made while it was gone, without the child moved out of it", () => {
    const s = session({ ...para("p", "parent"), children: [para("c", "child")] }, para("z", "end"));
    s.local((tx) => tx.removeBlock("p"));
    s.remote(ins("p", 6, "!"), { type: "moveBlock", id: "c", newParentId: null, index: 1 });
    s.undo();
    expect(s.text("p")).toBe("parent!");
    expect(s.store.records.get("p")!.childIds).toEqual([]);
    expect([...s.store.rootIds].sort()).toEqual(["c", "p", "z"]);
  });

  it("does not nest two blocks in each other when a collaborator turned them around", () => {
    const s = session({ ...para("p", "p"), children: [{ ...para("k", "k"), children: [para("c", "c")] }] }, para("z", "z"));
    s.local((tx) => tx.moveBlock("k", null, 1).moveBlock("c", null, 2));
    s.remote({ type: "moveBlock", id: "p", newParentId: "k", index: 0 });
    s.undo();
    expect(s.store.rootIds).toEqual(["k", "z"]);
    expect([...s.store.records.get("k")!.childIds].sort()).toEqual(["c", "p"]);
  });

  it("does not put a block back into a parent that a collaborator removed", () => {
    const s = session({ ...para("p", "parent"), children: [para("c", "child")] }, para("z", "end"));
    s.local((tx) => tx.removeBlock("c"));
    s.remote({ type: "removeBlock", id: "p" });
    s.undo();
    expect(s.store.rootIds).toEqual(["z"]);
    expect([...s.store.records.keys()]).toEqual(["z"]);
  });

  it("text put back next to deleted text lands on the right side of remote text", () => {
    const s = session(para("a", "opxq"));
    s.local((tx) => tx.replaceContent("a", 2, 3, []));
    s.remote(ins("a", 1, "n"), del("a", 2, 3)); // between o and p, then p itself
    s.undo();
    expect(s.text("a")).toBe("onxq");
  });

  it("a remote edit before the first local one leaks into nothing", () => {
    const s = session(para("a", "x"));
    s.remote(ins("a", 0, ">"));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 2 }, "1"));
    s.remote(ins("a", 0, ">"));
    s.undo();
    expect(s.text("a")).toBe(">>x");
  });

  it("maps the caret an undo restores", () => {
    const s = session(para("a", "hello"));
    s.local((tx) => tx.setSelection({ type: "text", anchor: { blockId: "a", offset: 5 }, focus: { blockId: "a", offset: 5 } }));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 5 }, "!"));
    s.remote(ins("a", 0, ">>"));
    s.undo();
    expect(s.selection).toEqual({ type: "text", anchor: { blockId: "a", offset: 7 }, focus: { blockId: "a", offset: 7 } });
  });
});

describe("undo around a remote or local conversion to code", () => {
  const chip = { type: "mention", attrs: { kind: "page", id: "1", label: "Page" } };
  const mixed = (): Block => ({ ...para("a"), content: [{ type: "text", text: "abc" }, chip, { type: "text", text: "xyz" }] });
  const toCode: Op = { type: "setType", id: "a", blockType: "codeBlock" };

  it("spells out a mention that comes back into code, and keeps later offsets right", () => {
    const s = session(mixed());
    s.local((tx) => tx.replaceContent("a", 3, 4, []));
    s.remote(toCode);
    s.undo();
    expect(s.store.records.get("a")!.content).toEqual([{ type: "text", text: "abc@Pagexyz" }]);
    s.remote(ins("a", 11, "!"));
    s.redo();
    expect(s.text("a")).toBe("abcxyz!");
  });

  it("does not bring back what a collaborator deleted when the conversion is undone", () => {
    const s = session(mixed());
    s.local((tx) => tx.setType("a", "codeBlock"));
    s.remote(del("a", 0, 1));
    s.undo();
    expect(s.store.records.get("a")).toMatchObject({ type: "paragraph", content: [{ text: "bc" }, chip, { text: "xyz" }] });
  });
});

describe("undo keeps characters, values and tables whole", () => {
  const linkTo = (href: string) => ({ type: "link", attrs: { href } });

  it("does not split an emoji that shares half of its code with the one it replaced", () => {
    const s = session(para("a", "a\u{1F600}b"));
    s.local((tx) => tx.replaceContent("a", 1, 3, [{ type: "text", text: "\u{1F601}" }]));
    s.remote(del("a", 1, 3));
    s.undo();
    expect(s.text("a")).toBe("a\u{1F600}b");
  });

  it("keeps the link address a collaborator set after mine", () => {
    const s = session({ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "link", marks: [linkTo("https://a.example")] }] });
    s.local((tx) => tx.replaceContent("a", 0, 4, [{ type: "text", text: "link", marks: [linkTo("https://b.example")] }]));
    s.remote({ type: "replaceContent", id: "a", from: 0, to: 4, inlines: [{ type: "text", text: "link", marks: [linkTo("https://c.example")] }] });
    s.undo();
    expect(s.store.records.get("a")!.content).toEqual([{ type: "text", text: "link", marks: [linkTo("https://c.example")] }]);
  });

  it("takes a very long remote insertion, and undoes next to it in linear time", () => {
    const s = session(para("a", "ab"), para("b", "x"));
    s.local((tx) => tx.insertText({ blockId: "a", offset: 1 }, "me"));
    s.remote(ins("a", 2, "y".repeat(150_000)));
    const start = performance.now();
    s.undo();
    expect(performance.now() - start).toBeLessThan(2000);
    expect(s.store.records.get("a")!.content).toEqual([{ type: "text", text: `a${"y".repeat(150_000)}b` }]);
  });

  it("keeps a split cell a collaborator wrote in, without making its row wider", () => {
    const cell = (id: string, text: string, colspan?: number): Block => ({ id, type: "tableCell", props: colspan ? { colspan } : {}, content: text ? [{ type: "text", text }] : [] });
    const s = session({ id: "t", type: "table", props: {}, children: [
      { id: "r1", type: "tableRow", props: {}, children: [cell("m", "m", 2), cell("c", "c")] },
      { id: "r2", type: "tableRow", props: {}, children: [cell("d", "d"), cell("e", "e"), cell("f", "f")] },
    ] });
    const pasted: Block = { id: "p", type: "table", props: {}, children: [{ id: "pr", type: "tableRow", props: {}, children: [cell("p1", "1"), cell("p2", "2")] }] };
    s.local((tx) => tx.pasteFragment({ type: "cells", tableId: "t", anchor: [0, 0], focus: [0, 0] }, [pasted]));
    const row = () => s.store.records.get("r1")!.childIds;
    expect(row()).toHaveLength(3);
    s.remote(ins(row()[1]!, 1, " theirs"));
    s.undo();
    expect(row()).toHaveLength(3);
    expect(tableGrid(s.store, r, "t").map((cells) => cells.length)).toEqual([3, 3]);
    expect(s.text("m")).toBe("m");
    expect(s.text(row()[1]!)).toContain("theirs");
  });
});
