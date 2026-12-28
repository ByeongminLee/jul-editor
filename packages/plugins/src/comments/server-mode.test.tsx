// @vitest-environment jsdom
// Server mode (`markMode: "server"`): the controller never touches the document, the host
// applies the mark with applyRemote, and a read-only reader can comment. Also the client
// mode rules that changed with Transaction.setMark (one undo step, convergence with a
// collaborator typing inside the same sentence).
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { coreBlocks, coreInlines, coreMarks, createEditor, createRegistry } from "@jul-editor/core";
import type { Doc, Editor } from "@jul-editor/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryHub } from "../collaboration/memory-transport.js";
import { connect, docJson, until, type } from "../collaboration/test-utils.js";
import { createMemoryCommentAdapter } from "./adapter.js";
import type { CommentAdapter } from "./adapter.js";
import { createCommentsController } from "./controller.js";
import { commentMark, findCommentRanges } from "./mark.js";
import { CommentsPanel, CommentsProvider, EN_COMMENT_LABELS, useComments } from "./react.js";
import { commentMarkOps, removeCommentMarkOps } from "./server.js";
import type { CommentAuthor } from "./types.js";

const registry = createRegistry({ blocks: coreBlocks, inlines: coreInlines, marks: [...coreMarks, commentMark] });
const me: CommentAuthor = { id: "u1", name: "Mina", color: "#08f" };
const makeDoc = (): Doc => ({
  version: 1,
  blocks: [
    { id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "hello brave world" }] },
    { id: "p2", type: "paragraph", props: {}, content: [{ type: "text", text: "second block" }] },
  ],
});
const sel = (blockId: string, from: number, to = from) => ({ type: "text" as const, anchor: { blockId, offset: from }, focus: { blockId, offset: to } });

let editor: Editor;
let element: HTMLElement;
const editors: Editor[] = [];

function mount(doc: Doc = makeDoc(), readOnly = false): Editor {
  element = document.createElement("div");
  document.body.appendChild(element);
  editor = createEditor({ element, registry, defaultValue: doc, readOnly });
  editors.push(editor);
  return editor;
}
const plainOf = (id: string) => (editor.getState().store.records.get(id)?.content ?? []).map((i) => (i as { text?: string }).text ?? "").join("");
/** Applies the server's mark for `threadId` to `ed` the way a host does (a remote commit, no undo step). */
function serverApply(ed: Editor, anchor: unknown, threadId: string): boolean {
  const ops = commentMarkOps(ed.getState().store, registry, anchor as never, threadId);
  if (!ops) return false;
  ed.applyRemote(ops);
  return true;
}

beforeEach(() => {
  document.body.innerHTML = "";
});
afterEach(() => {
  cleanup();
  for (const ed of editors.splice(0)) ed.destroy();
});

describe("server mode never changes the document", () => {
  it("createThread gets the text anchor with ranges, and the store is untouched", async () => {
    mount();
    const adapter = createMemoryCommentAdapter();
    const spy = vi.spyOn(adapter, "createThread");
    const c = createCommentsController({ editor, adapter, author: me, registry, markMode: "server" });
    editor.update((tx) => tx.setSelection(sel("p1", 6, 11)));
    const before = editor.getState().store;
    expect(c.beginDraft()).toBe(true);
    const thread = await c.submitDraft("why brave?");
    expect(thread?.anchor).toEqual({ type: "text", quote: "brave", ranges: [{ blockId: "p1", from: 6, to: 11 }] });
    expect(spy.mock.calls[0]![0].anchor).toEqual({ type: "text", quote: "brave", ranges: [{ blockId: "p1", from: 6, to: 11 }] });
    expect(editor.getState().store).toBe(before);
    expect(findCommentRanges(editor.getState().store).size).toBe(0);
    c.destroy();
  });

  it("delete thread and delete of the last comment leave the document alone", async () => {
    mount();
    const adapter = createMemoryCommentAdapter();
    const c = createCommentsController({ editor, adapter, author: me, registry, markMode: "server" });
    const a = await adapter.createThread({ anchor: { type: "text", quote: "brave" }, body: "a", author: me });
    const b = await adapter.createThread({ anchor: { type: "text", quote: "world" }, body: "b", author: me });
    serverApply(editor, { type: "text", quote: "brave", ranges: [{ blockId: "p1", from: 6, to: 11 }] }, a.id);
    const before = editor.getState().store;
    await c.deleteComment(a.id, a.comments[0]!.id);
    await c.deleteThread(b.id);
    expect(editor.getState().store).toBe(before);
    c.destroy();
  });

  it("client mode still adds one undo step, and undo removes the mark", async () => {
    mount();
    const adapter = createMemoryCommentAdapter();
    const c = createCommentsController({ editor, adapter, author: me, registry });
    editor.update((tx) => tx.setSelection(sel("p1", 6, 11)));
    c.beginDraft();
    const thread = await c.submitDraft("client");
    expect(findCommentRanges(editor.getState().store).get(thread!.id)).toEqual([{ blockId: "p1", from: 6, to: 11 }]);
    editor.commands.undo();
    expect(findCommentRanges(editor.getState().store).size).toBe(0);
    c.destroy();
  });

  it("a failed createThread keeps the draft open with its text and sets error", async () => {
    mount();
    const adapter = createMemoryCommentAdapter();
    let fail = true;
    const real = adapter.createThread.bind(adapter);
    const flaky: CommentAdapter = { ...adapter, createThread: (input) => (fail ? Promise.reject(new Error("offline")) : real(input)) };
    const c = createCommentsController({ editor, adapter: flaky, author: me, registry, markMode: "server" });
    editor.update((tx) => tx.setSelection(sel("p1", 6, 11)));
    c.beginDraft();
    expect(await c.submitDraft("retry me")).toBeNull();
    expect(c.getState().draft).not.toBeNull();
    expect(c.getState().error).toBe(true);
    fail = false;
    expect(await c.submitDraft("retry me")).not.toBeNull();
    expect(c.getState().draft).toBeNull();
    expect(c.getState().error).toBe(false);
    c.destroy();
  });

  it("the React composer keeps the typed text after a failed submit and shows the error", async () => {
    mount();
    const adapter: CommentAdapter = { ...createMemoryCommentAdapter(), createThread: () => Promise.reject(new Error("offline")) };
    let open: (() => void) | null = null;
    // a probe inside the provider hands out the controller the panel uses
    function Probe(): null {
      const c = useComments();
      open = () => c?.controller.beginDraft();
      return null;
    }
    render(
      <CommentsProvider editor={editor} adapter={adapter} author={me} markMode="server" locale="en">
        <Probe />
        <CommentsPanel />
      </CommentsProvider>,
    );
    await waitFor(() => expect(open).not.toBeNull());
    editor.update((tx) => tx.setSelection(sel("p1", 6, 11)));
    act(() => open!());
    fireEvent.change(screen.getByRole("textbox", { name: EN_COMMENT_LABELS.placeholderNew }), { target: { value: "keep me" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: EN_COMMENT_LABELS.submit }));
    });
    expect((screen.getByRole("textbox", { name: EN_COMMENT_LABELS.placeholderNew }) as HTMLTextAreaElement).value).toBe("keep me");
    expect(screen.getByText(EN_COMMENT_LABELS.createFailed)).toBeTruthy();
  });
});

describe("read-only reader and applyRemote", () => {
  it("selects, keeps the quote, and after the host applies the mark the thread is attached", async () => {
    mount(makeDoc(), true);
    const adapter = createMemoryCommentAdapter();
    const c = createCommentsController({ editor, adapter, author: me, registry, markMode: "server" });
    editor.update((tx) => tx.setSelection(sel("p1", 6, 11)));
    expect(c.getState().canAdd).toBe(true);
    expect(c.beginDraft()).toBe(true);
    expect(c.getState().draft).toMatchObject({ type: "text", quote: "brave" });
    // the host's server: create the thread, then apply the mark on the copy it serves
    const thread = await c.submitDraft("reader comment");
    expect(c.getState().threads[0]).toMatchObject({ detached: true });
    expect(serverApply(editor, thread!.anchor, thread!.id)).toBe(true);
    expect(c.getState().threads[0]).toMatchObject({ detached: false, ranges: [{ blockId: "p1", from: 6, to: 11 }] });
    c.destroy();
  });

  it("clicking the highlighted text selects the thread", async () => {
    mount(makeDoc(), true);
    const adapter = createMemoryCommentAdapter();
    let controller: ReturnType<typeof useComments> = null;
    function Probe(): null {
      controller = useComments();
      return null;
    }
    const thread = await adapter.createThread({ anchor: { type: "text", quote: "brave" }, body: "x", author: me });
    serverApply(editor, { type: "text", quote: "brave", ranges: [{ blockId: "p1", from: 6, to: 11 }] }, thread.id);
    render(
      <CommentsProvider editor={editor} adapter={adapter} author={me} markMode="server" locale="en">
        <Probe />
        <CommentsPanel />
      </CommentsProvider>,
    );
    await waitFor(() => expect(controller?.state.ready).toBe(true));
    const highlight = element.querySelector(`[data-mark-thread-id="${thread.id}"]`)!;
    await act(async () => {
      fireEvent.click(highlight);
    });
    expect(controller!.state.selectedThreadId).toBe(thread.id);
  });

  it("overlapping comments on the same text both attach", async () => {
    mount(makeDoc(), true);
    const adapter = createMemoryCommentAdapter();
    const c = createCommentsController({ editor, adapter, author: me, registry, markMode: "server" });
    const a = await adapter.createThread({ anchor: { type: "text", quote: "hello brave" }, body: "a", author: me });
    const b = await adapter.createThread({ anchor: { type: "text", quote: "brave world" }, body: "b", author: me });
    serverApply(editor, { type: "text", quote: "hello brave", ranges: [{ blockId: "p1", from: 0, to: 11 }] }, a.id);
    serverApply(editor, { type: "text", quote: "brave world", ranges: [{ blockId: "p1", from: 6, to: 17 }] }, b.id);
    expect(c.getState().threads.every((v) => !v.detached)).toBe(true);
    expect(c.getState().threads.map((v) => v.ranges)).toEqual([
      [{ blockId: "p1", from: 0, to: 11 }],
      [{ blockId: "p1", from: 6, to: 17 }],
    ]);
    c.destroy();
  });

  it("applyRemote adds no undo step for the user", () => {
    mount(makeDoc(), false);
    editor.update((tx) => tx.insertText({ blockId: "p1", offset: 0 }, "X"));
    serverApply(editor, { type: "text", quote: "brave", ranges: [{ blockId: "p1", from: 7, to: 12 }] }, "t1");
    expect(findCommentRanges(editor.getState().store).get("t1")).toEqual([{ blockId: "p1", from: 7, to: 12 }]);
    editor.commands.undo(); // reverts the typed X only
    expect(plainOf("p1")).toBe("hello brave world");
  });

  it("removeCommentMarkOps applied by the host removes the highlight", () => {
    mount(makeDoc(), true);
    serverApply(editor, { type: "text", quote: "brave", ranges: [{ blockId: "p1", from: 6, to: 11 }] }, "t1");
    editor.applyRemote(removeCommentMarkOps(editor.getState().store, "t1"));
    expect(findCommentRanges(editor.getState().store).get("t1")).toBeUndefined();
  });
});

describe("client mode with a collaborator typing in the same sentence", () => {
  it("both copies converge and the comment covers the same words", async () => {
    const doc = makeDoc();
    const hub = createMemoryHub({ authority: { registry, doc } });
    const mk = (): Editor => {
      const el = document.createElement("div");
      document.body.appendChild(el);
      const ed = createEditor({ element: el, registry, defaultValue: doc });
      editors.push(ed);
      return ed;
    };
    const a = mk();
    const b = mk();
    const pa = connect(hub, a, "a");
    const pb = connect(hub, b, "b");
    await until(() => pa.client.getStatus() === "connected", hub);
    await until(() => pb.client.getStatus() === "connected", hub);

    const c = createCommentsController({ editor: a, adapter: createMemoryCommentAdapter(), author: me, registry });
    a.update((tx) => tx.setSelection(sel("p1", 6, 11)));
    c.beginDraft();
    const submitted = c.submitDraft("concurrent");
    type(b, "p1", 2, "XY"); // collaborator types before the mark reaches the room
    const thread = await submitted;
    await hub.idle();
    await until(() => docJson(a) === docJson(b), hub);

    expect(docJson(a)).toBe(docJson(b));
    const ranges = findCommentRanges(a.getState().store).get(thread!.id)!;
    const text = a.getState().store.records.get("p1")!.content!.map((i) => (i as { text?: string }).text ?? "").join("");
    expect(ranges.map((r) => text.slice(r.from, r.to)).join("")).toBe("brave");
    expect(findCommentRanges(b.getState().store).get(thread!.id)).toEqual(ranges);
    c.destroy();
    pa.client.destroy();
    pb.client.destroy();
  });
});

describe("a selection over very many blocks", () => {
  const long: Doc = { version: 1, blocks: Array.from({ length: 51 }, (_, i) => ({ id: `b${i}`, type: "paragraph", props: {}, content: [{ type: "text", text: `line ${i}` }] })) };
  const all = { type: "text" as const, anchor: { blockId: "b0", offset: 0 }, focus: { blockId: "b50", offset: 7 } };

  it("is marked in every block in client mode, and starts no draft the server would refuse", async () => {
    mount(long);
    const c = createCommentsController({ editor, adapter: createMemoryCommentAdapter(), author: me, registry });
    editor.update((tx) => tx.setSelection(all));
    expect(c.beginDraft()).toBe(true);
    const thread = await c.submitDraft("long");
    expect(findCommentRanges(editor.getState().store).get(thread!.id)).toHaveLength(51);
    c.destroy();
    const server = createCommentsController({ editor, adapter: createMemoryCommentAdapter(), author: me, registry, markMode: "server" });
    editor.update((tx) => tx.setSelection(all));
    expect(server.beginDraft()).toBe(false);
    server.destroy();
  });
});
