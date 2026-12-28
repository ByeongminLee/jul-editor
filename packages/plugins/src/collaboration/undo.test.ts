// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { docJson, docOf, para, room, text, type } from "./test-utils.js";
import type { Peer } from "./test-utils.js";

const live: Peer[] = [];
afterEach(() => {
  for (const p of live.splice(0)) p.client.destroy();
  document.body.innerHTML = "";
});

describe("remote ops and local undo history", () => {
  it("a purely remote edit is not undoable locally", async () => {
    const { hub, peers } = await room(["a", "b"]);
    live.push(...peers);
    const [a, b] = peers as [Peer, Peer];
    type(b.editor, "b", 5, "!!");
    await hub.idle();
    expect(text(a.editor, "b")).toBe("world!!");
    a.editor.commands.undo(); // a never edited anything: nothing to undo
    await hub.idle();
    expect(text(a.editor, "b")).toBe("world!!");
    expect(text(b.editor, "b")).toBe("world!!");
  });

  it("undo reverts only my edit, keeping a remote edit made in between (other block)", async () => {
    const { hub, peers } = await room(["a", "b"]);
    live.push(...peers);
    const [a, b] = peers as [Peer, Peer];
    type(a.editor, "a", 5, "?");
    type(b.editor, "b", 5, "!");
    await hub.idle();
    expect(text(a.editor, "a")).toBe("hello?");
    expect(text(a.editor, "b")).toBe("world!");
    a.editor.commands.undo();
    expect(text(a.editor, "a")).toBe("hello");
    expect(text(a.editor, "b")).toBe("world!"); // the collaborator's text survived my undo
    await hub.idle();
    // the undo itself is a normal local edit and replicates
    expect(text(b.editor, "a")).toBe("hello");
    expect(text(b.editor, "b")).toBe("world!");
    expect(docJson(a.editor)).toBe(docJson(b.editor));
  });

  it("undo then redo round-trips and replicates, remote text in the same block survives", async () => {
    const { hub, peers } = await room(["a", "b"]);
    live.push(...peers);
    const [a, b] = peers as [Peer, Peer];
    type(a.editor, "a", 0, ">>");
    await hub.idle();
    type(b.editor, "a", text(b.editor, "a").length, "<<"); // remote edit to the same block
    await hub.idle();
    expect(text(a.editor, "a")).toBe(">>hello<<");
    a.editor.commands.undo();
    expect(text(a.editor, "a")).toBe("hello<<");
    await hub.idle();
    expect(docJson(b.editor)).toBe(docJson(a.editor));
    a.editor.commands.redo();
    await hub.idle();
    expect(text(a.editor, "a")).toBe(">>hello<<");
    expect(docJson(b.editor)).toBe(docJson(a.editor));
  });

  it("a burst of remote edits never creates an undo entry", async () => {
    const { hub, peers } = await room(["a", "b"]);
    live.push(...peers);
    const [a, b] = peers as [Peer, Peer];
    for (let i = 0; i < 5; i++) type(b.editor, "b", 5 + i, "r");
    await hub.idle();
    expect(text(a.editor, "b")).toBe("worldrrrrr");
    a.editor.commands.undo();
    expect(text(a.editor, "b")).toBe("worldrrrrr");
  });

  // Minimal form of convergence seed 7147. b's removal changed nothing on a's
  // screen, so a's undo snapshot never heard of it, but it did hear of b's
  // re-insert: the snapshot then held block "a" twice.
  it("two people remove the same block, both undo: the block is back once", async () => {
    const { hub, peers } = await room(["a", "b"]);
    live.push(...peers);
    const [a, b] = peers as [Peer, Peer];
    a.editor.update((tx) => tx.removeBlock("a"));
    b.editor.update((tx) => tx.removeBlock("a"));
    await hub.idle();
    b.editor.commands.undo();
    await hub.idle();
    a.editor.commands.undo();
    await hub.idle();
    for (const p of [a, b]) expect(p.editor.getState().store.rootIds).toEqual(["a", "b"]);
    expect(docJson(a.editor)).toBe(docJson(b.editor));
  });

  it.each([0, 1])("two people remove the same block: one undo is enough to get it back (%i)", async (who) => {
    const { hub, peers } = await room(["a", "b"]);
    live.push(...peers);
    for (const p of peers) p.editor.update((tx) => tx.removeBlock("a"));
    await hub.idle();
    peers[who]!.editor.commands.undo();
    await hub.idle();
    for (const p of peers) expect(p.editor.getState().store.rootIds).toEqual(["a", "b"]);
  });

  it.each(["remove", "undo"] as const)("a child moved out while its parent was removed is not duplicated by undoing the removal (%s)", async (when) => {
    const doc = docOf({ ...para("p", "parent"), children: [para("c", "child")] }, para("z", "end"));
    const { hub, peers } = await room(["a", "b"], undefined, doc);
    live.push(...peers);
    const [a, b] = peers as [Peer, Peer];
    b.editor.update((tx) => tx.removeBlock("p"));
    a.editor.update((tx) => tx.moveBlock("c", null, 2)); // a leads, so this is sequenced first
    if (when === "undo") b.editor.commands.undo(); // b has not seen the move yet
    await hub.idle();
    if (when === "remove") b.editor.commands.undo();
    await hub.idle();
    for (const p of [a, b]) {
      const { store } = p.editor.getState();
      expect([...store.rootIds].sort()).toEqual(["c", "p", "z"]);
      expect(store.records.get("p")!.childIds).toEqual([]);
    }
    expect(docJson(a.editor)).toBe(docJson(b.editor));
  });

  it("undoing my removal brings back the text and marks a collaborator added meanwhile", async () => {
    const { hub, peers } = await room(["a", "b"]);
    live.push(...peers);
    const [a, b] = peers as [Peer, Peer];
    b.editor.update((tx) => tx.removeBlock("a"));
    type(a.editor, "a", 5, " there");
    a.editor.update((tx) => tx.setMark("a", 0, 5, { type: "bold" }, true));
    await hub.idle();
    b.editor.commands.undo();
    await hub.idle();
    for (const p of [a, b]) expect(p.editor.getState().store.records.get("a")!.content).toEqual([{ type: "text", text: "hello", marks: [{ type: "bold" }] }, { type: "text", text: " there" }]);
  });
});
