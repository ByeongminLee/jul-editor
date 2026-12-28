// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { coreRegistry } from "../model/builtins.js";
import type { Block, Doc } from "../model/types.js";
import { linkAt } from "../index.js";
import { createEditor } from "./editor.js";

function twoParas(): Doc {
  return {
    version: 1,
    blocks: [
      { id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "hello" }] },
      { id: "p2", type: "paragraph", props: {}, content: [{ type: "text", text: "world" }] },
    ],
  };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("createEditor", () => {
  it("opens a slash suggestion for typed slash, not for visiting an existing slash", () => {
    const range = Range.prototype as Range & { getClientRects: () => DOMRectList; getBoundingClientRect: () => DOMRect };
    range.getClientRects ??= () => [] as unknown as DOMRectList;
    range.getBoundingClientRect ??= () => new DOMRect();
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [{ id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "/" }] }] } });
    const updates: { open: boolean; query: string }[] = [];
    const suggestion = editor.registerSuggestion({ char: "/", startOfLine: true, onUpdate: ({ open, query }) => updates.push({ open, query }) });
    const at = (offset: number) => ({ type: "text" as const, anchor: { blockId: "p1", offset }, focus: { blockId: "p1", offset } });

    editor.update((tx) => tx.setSelection(at(1)));
    expect(updates).toEqual([]);
    editor.update((tx) => tx.setSelection(at(0)));
    editor.update((tx) => tx.setSelection(at(1)));
    expect(updates).toEqual([]);

    editor.update((tx) => tx.replaceContent("p1", 0, 1, []).setSelection(at(0)));
    element.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "/", bubbles: true, cancelable: true }));
    expect(updates.at(-1)).toEqual({ open: true, query: "" });
    suggestion.closeSuggestion();
    editor.update((tx) => tx.setSelection(at(0)));
    editor.update((tx) => tx.setSelection(at(1)));
    expect(updates.at(-1)).toEqual({ open: false, query: "" });
    editor.destroy();
  });

  it("End/Home move a caret within its text line and cancel page navigation", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [{ id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "alpha\nbeta" }] }] } });
    const caret = (offset: number) => ({ type: "text" as const, anchor: { blockId: "p1", offset }, focus: { blockId: "p1", offset } });
    const press = (key: string, shiftKey = false) => {
      const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
      element.dispatchEvent(event);
      return event;
    };

    editor.update((tx) => tx.setSelection(caret(2)));
    expect(press("End").defaultPrevented).toBe(true);
    expect(editor.getState().selection).toEqual(caret(5));

    editor.update((tx) => tx.setSelection(caret(9)));
    expect(press("Home").defaultPrevented).toBe(true);
    expect(editor.getState().selection).toEqual(caret(6));

    editor.update((tx) => tx.setSelection(caret(2)));
    expect(press("End", true).defaultPrevented).toBe(true);
    expect(editor.getState().selection).toEqual({ type: "text", anchor: { blockId: "p1", offset: 2 }, focus: { blockId: "p1", offset: 5 } });
    editor.destroy();
  });

  it("End uses the live DOM caret when keydown races ahead of selectionchange", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
    const text = element.querySelector('[data-id="p1"] [data-jul-editor-content]')!.firstChild!;
    window.getSelection()!.collapse(text, 2);
    expect(editor.getState().selection).toBeNull();

    const event = new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(editor.getState().selection).toEqual({ type: "text", anchor: { blockId: "p1", offset: 5 }, focus: { blockId: "p1", offset: 5 } });
    editor.destroy();
  });

  it("getDoc/setDoc round-trip and reset history", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });

    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["p1", "p2"]);

    editor.update((tx) => tx.insertText({ blockId: "p1", offset: 5 }, "!"));
    editor.commands.undo();
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "hello" }]);

    const fresh: Doc = { version: 1, blocks: [{ id: "q1", type: "paragraph", props: {}, content: [{ type: "text", text: "fresh" }] }] };
    editor.setDoc(fresh);
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["q1"]);
    editor.commands.undo(); // history was cleared by setDoc -- a no-op, not a revert to the old doc
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["q1"]);

    editor.destroy();
  });

  it("update() pushes an undoable history entry; undo/redo restore state", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });

    editor.update((tx) => tx.insertText({ blockId: "p1", offset: 5 }, "!"));
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "hello!" }]);

    editor.commands.undo();
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "hello" }]);

    editor.commands.redo();
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "hello!" }]);

    editor.destroy();
  });

  it("a selection-only update() is not pushed to history (nothing to undo)", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });

    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 0 }, focus: { blockId: "p1", offset: 0 } }));
    editor.commands.undo(); // no history entry to pop -- a no-op
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "hello" }]);

    editor.destroy();
  });

  it("commands.toggleMark/indent/outdent operate on the current selection", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });

    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 0 }, focus: { blockId: "p1", offset: 5 } }));
    editor.commands.toggleMark("bold");
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "hello", marks: [{ type: "bold" }] }]);

    editor.commands.indent(); // p1 has no preceding sibling -- a no-op, must not throw
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["p1", "p2"]);

    editor.destroy();
  });

  it("native Cmd+Z/Cmd+Shift+Z (beforeinput historyUndo/historyRedo) route to the injected history", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });

    editor.update((tx) => tx.insertText({ blockId: "p1", offset: 5 }, "!"));
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "hello!" }]);

    element.dispatchEvent(new InputEvent("beforeinput", { inputType: "historyUndo", bubbles: true, cancelable: true } as InputEventInit));
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "hello" }]);

    element.dispatchEvent(new InputEvent("beforeinput", { inputType: "historyRedo", bubbles: true, cancelable: true } as InputEventInit));
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "hello!" }]);

    editor.destroy();
  });

  it("on('change') fires after a committed update", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
    let seen = 0;
    const off = editor.on("change", () => {
      seen++;
    });

    editor.update((tx) => tx.insertText({ blockId: "p1", offset: 5 }, "!"));
    expect(seen).toBe(1);

    off();
    editor.update((tx) => tx.insertText({ blockId: "p1", offset: 6 }, "?"));
    expect(seen).toBe(1); // unsubscribed

    editor.destroy();
  });
});

describe("createEditor: table commands", () => {
  it("insertTable inserts after the current selection's block, caret in its first cell, one undo removes it", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });

    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 0 }, focus: { blockId: "p1", offset: 0 } }));
    editor.commands.insertTable(2, 2);

    const doc = editor.getDoc();
    expect(doc.blocks.map((b) => b.type)).toEqual(["paragraph", "table", "paragraph"]);
    const sel = editor.getState().selection;
    expect(sel?.type).toBe("text");
    if (sel?.type === "text") expect(editor.getState().store.records.get(sel.anchor.blockId)?.type).toBe("tableCell");

    editor.commands.undo();
    expect(editor.getDoc().blocks.map((b) => b.type)).toEqual(["paragraph", "paragraph"]);
  });

  it("addRowAfter/addColumnAfter/deleteRow/deleteColumn/deleteTable/toggleHeaderRow all resolve from the current selection", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 0 }, focus: { blockId: "p1", offset: 0 } }));
    editor.commands.insertTable(2, 2);
    const tableId = editor.getDoc().blocks[1]!.id;

    editor.commands.addRowAfter();
    expect(editor.getDoc().blocks[1]!.children).toHaveLength(3);

    editor.commands.addColumnAfter();
    expect(editor.getDoc().blocks[1]!.children![0]!.children).toHaveLength(3);

    editor.commands.deleteRow();
    expect(editor.getDoc().blocks[1]!.children).toHaveLength(2);

    editor.commands.deleteColumn();
    expect(editor.getDoc().blocks[1]!.children![0]!.children).toHaveLength(2);

    editor.commands.toggleHeaderRow();
    expect(editor.getDoc().blocks[1]!.props.headerRow).toBe(false);

    editor.commands.deleteTable();
    expect(editor.getDoc().blocks.some((b) => b.id === tableId)).toBe(false);

    editor.destroy();
  });

  it("every table command no-ops when the selection isn't inside a table", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 0 }, focus: { blockId: "p1", offset: 0 } }));
    const before = editor.getDoc();

    editor.commands.addRowAfter();
    editor.commands.addColumnAfter();
    editor.commands.deleteRow();
    editor.commands.deleteColumn();
    editor.commands.deleteTable();
    editor.commands.toggleHeaderRow();
    editor.commands.mergeCells();
    editor.commands.splitCell();
    editor.commands.moveRowUp();
    editor.commands.moveRowDown();
    editor.commands.moveColumnLeft();
    editor.commands.moveColumnRight();

    expect(editor.getDoc()).toEqual(before);
    editor.destroy();
  });
});

describe("createEditor: merge/split/move table commands", () => {
  function makeTableEditor() {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 0 }, focus: { blockId: "p1", offset: 0 } }));
    editor.commands.insertTable(3, 3);
    const tableId = editor.getDoc().blocks[1]!.id;
    return { editor, tableId };
  }

  it("mergeCells merges the current cells selection, splitCell restores it, one undo step each", () => {
    const { editor, tableId } = makeTableEditor();
    editor.update((tx) => tx.setSelection({ type: "cells", tableId, anchor: [0, 0], focus: [1, 1] }));

    editor.commands.mergeCells();
    const table = editor.getDoc().blocks[1]!;
    expect(table.children).toHaveLength(3);
    expect(table.children![0]!.children).toHaveLength(2); // row 0: the merged anchor + the untouched 3rd cell
    expect(table.children![0]!.children![0]!.props).toMatchObject({ colspan: 2, rowspan: 2 });
    const sel = editor.getState().selection;
    expect(sel?.type).toBe("text");

    editor.commands.undo();
    expect(editor.getDoc().blocks[1]!.children![0]!.children).toHaveLength(3); // back to a plain 3x3

    editor.commands.mergeCells();
    const mergedCellId = editor.getDoc().blocks[1]!.children![0]!.children![0]!.id;
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: mergedCellId, offset: 0 }, focus: { blockId: mergedCellId, offset: 0 } }));
    editor.commands.splitCell();
    expect(editor.getDoc().blocks[1]!.children![0]!.children).toHaveLength(3);
    expect(editor.getDoc().blocks[1]!.children![1]!.children).toHaveLength(3);

    editor.destroy();
  });

  it("mergeCells is a no-op for a single-cell (non-rectangle) cells selection", () => {
    const { editor, tableId } = makeTableEditor();
    editor.update((tx) => tx.setSelection({ type: "cells", tableId, anchor: [0, 0], focus: [0, 0] }));
    const before = editor.getDoc();
    editor.commands.mergeCells();
    expect(editor.getDoc()).toEqual(before);
    editor.destroy();
  });

  it("moveRowDown/moveColumnRight reorder around the current cell; moveRowUp/moveColumnLeft no-op at the edge", () => {
    const { editor } = makeTableEditor();
    const firstRowId = editor.getDoc().blocks[1]!.children![0]!.id;
    const firstCellId = editor.getDoc().blocks[1]!.children![0]!.children![0]!.id;
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: firstCellId, offset: 0 }, focus: { blockId: firstCellId, offset: 0 } }));

    // Already at row 0/col 0 -- "up"/"left" are no-ops.
    const before = editor.getDoc();
    editor.commands.moveRowUp();
    editor.commands.moveColumnLeft();
    expect(editor.getDoc()).toEqual(before);

    editor.commands.moveRowDown();
    expect(editor.getDoc().blocks[1]!.children![1]!.id).toBe(firstRowId);

    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: firstCellId, offset: 0 }, focus: { blockId: firstCellId, offset: 0 } }));
    editor.commands.moveColumnRight();
    expect(editor.getDoc().blocks[1]!.children![1]!.children![1]!.id).toBe(firstCellId);

    editor.destroy();
  });
});

describe("drag handle core API", () => {
  function threeParas(): Doc {
    return {
      version: 1,
      blocks: [
        { id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "one" }] },
        { id: "p2", type: "paragraph", props: {}, content: [{ type: "text", text: "two" }] },
        { id: "p3", type: "paragraph", props: {}, content: [{ type: "text", text: "three" }] },
      ],
    };
  }

  it("getBlockAtPoint returns null when the point misses every block (jsdom never lays out real geometry)", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: threeParas() });
    expect(editor.getBlockAtPoint(0, 0)).toBeNull();
    editor.destroy();
  });

  it("getBlockAtPoint resolves the nearest block across the editor's padded canvas", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: threeParas() });
    const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom, width: right - left, height: bottom - top } as DOMRect);
    element.getBoundingClientRect = () => rect(0, 0, 400, 300);
    for (const [id, top] of [["p1", 20], ["p2", 80], ["p3", 140]] as const) {
      const block = element.querySelector(`[data-id="${id}"]`) as HTMLElement;
      block.getBoundingClientRect = () => rect(70, top, 330, top + 30);
    }
    const original = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => element });
    try {
      expect(editor.getBlockAtPoint(12, 88)?.id).toBe("p2");
      expect(editor.getBlockAtPoint(12, 128)?.id).toBe("p3");
      expect(editor.getBlockAtPoint(12, 265)?.id).toBe("p3");
      expect(editor.getBlockAtPoint(-5, 88)).toBeNull();
    } finally {
      if (original) Object.defineProperty(document, "elementFromPoint", original);
      else delete (document as { elementFromPoint?: unknown }).elementFromPoint;
      editor.destroy();
    }
  });

  it("getBlockRect finds a rendered block's wrapper, null once removed", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: threeParas() });
    expect(editor.getBlockRect("p2")).not.toBeNull();
    expect(editor.getBlockRect("does-not-exist")).toBeNull();
    editor.update((tx) => tx.removeBlock("p2"));
    expect(editor.getBlockRect("p2")).toBeNull();
    editor.destroy();
  });

  it("moveBlockTo reorders a sibling before/after another, one undo step, selection follows the moved block", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: threeParas() });

    editor.moveBlockTo("p3", { targetId: "p1", placement: "before" });
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["p3", "p1", "p2"]);
    expect(editor.getState().selection).toEqual({ type: "block", ids: ["p3"] });

    editor.commands.undo();
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["p1", "p2", "p3"]);

    editor.moveBlockTo("p1", { targetId: "p2", placement: "after" });
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["p2", "p1", "p3"]);

    editor.destroy();
  });

  it("dropping a block in its current gap does not consume an undo step", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: threeParas() });

    editor.update((tx) => tx.insertText({ blockId: "p1", offset: 3 }, "!"));
    editor.moveBlockTo("p1", { targetId: "p2", placement: "before" });
    editor.commands.undo();

    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "one" }]);
    editor.destroy();
  });

  it("moveBlockTo 'child' nests under a container block (paragraph admits any children)", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: threeParas() });

    editor.moveBlockTo("p3", { targetId: "p1", placement: "child" });
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["p1", "p2"]);
    expect(editor.getState().store.records.get("p1")?.childIds).toEqual(["p3"]);
    expect(editor.getState().store.records.get("p3")?.parentId).toBe("p1");

    editor.destroy();
  });

  it("moveBlockTo rejects dropping a block into its own descendant", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: threeParas() });
    editor.moveBlockTo("p3", { targetId: "p1", placement: "child" }); // p3 is now p1's child
    const before = editor.getDoc();

    editor.moveBlockTo("p1", { targetId: "p3", placement: "after" }); // p3 is p1's own descendant
    editor.moveBlockTo("p1", { targetId: "p3", placement: "child" });
    editor.moveBlockTo("p1", { targetId: "p1", placement: "after" }); // dropping onto itself

    expect(editor.getDoc()).toEqual(before);
    editor.destroy();
  });

  it("moveBlockTo rejects a schema-invalid target (e.g. nesting into a codeBlock)", () => {
    const doc: Doc = {
      version: 1,
      blocks: [
        { id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "one" }] },
        { id: "c1", type: "codeBlock", props: {}, content: [{ type: "text", text: "code" }] },
      ],
    };
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: doc });
    const before = editor.getDoc();

    editor.moveBlockTo("p1", { targetId: "c1", placement: "child" });

    expect(editor.getDoc()).toEqual(before);
    editor.destroy();
  });

  it("moveBlockTo is a no-op for an unknown id/targetId (no history entry pushed)", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: threeParas() });
    const before = editor.getDoc();

    editor.moveBlockTo("missing", { targetId: "p1", placement: "after" });
    editor.moveBlockTo("p1", { targetId: "missing", placement: "after" });
    editor.commands.undo(); // nothing was pushed -- must not disturb the doc either

    expect(editor.getDoc()).toEqual(before);
    editor.destroy();
  });

  function fourParas(): Doc {
    return {
      version: 1,
      blocks: [
        { id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "one" }] },
        { id: "p2", type: "paragraph", props: {}, content: [{ type: "text", text: "two" }] },
        { id: "p3", type: "paragraph", props: {}, content: [{ type: "text", text: "three" }] },
        { id: "p4", type: "paragraph", props: {}, content: [{ type: "text", text: "four" }] },
      ],
    };
  }

  it("moveBlocksTo moves a multi-block selection preserving order, as ONE undo step", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: fourParas() });

    // Drag [p1, p3] (doc order) to land after p4.
    editor.moveBlocksTo(["p1", "p3"], { targetId: "p4", placement: "after" });
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["p2", "p4", "p1", "p3"]);
    expect(editor.getState().selection).toEqual({ type: "block", ids: ["p1", "p3"] });

    // A single undo reverts the WHOLE multi-block move, not just the last id.
    editor.commands.undo();
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["p1", "p2", "p3", "p4"]);

    editor.destroy();
  });

  it("moveBlocksTo dropping [p1, p3] before p2 keeps their relative order (p1 then p3)", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: fourParas() });

    editor.moveBlocksTo(["p1", "p3"], { targetId: "p2", placement: "before" });
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["p1", "p3", "p2", "p4"]);

    editor.destroy();
  });

  describe("stored marks (collapsed-caret toggleMark)", () => {
    const caret = (blockId: string, offset: number) => ({ type: "text" as const, anchor: { blockId, offset }, focus: { blockId, offset } });

    it("on('marks') fires and getActiveMarks reflects the pending mark", () => {
      const element = document.createElement("div");
      document.body.appendChild(element);
      const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
      editor.update((tx) => tx.setSelection(caret("p1", 2)));
      const seen: string[][] = [];
      const off = editor.on("marks", () => seen.push(editor.getActiveMarks().map((m) => m.type)));
      editor.commands.toggleMark("bold");
      expect(editor.getActiveMarks().map((m) => m.type)).toEqual(["bold"]);
      expect(seen).toEqual([["bold"]]);
      editor.commands.toggleMark("bold");
      expect(editor.getActiveMarks()).toEqual([]);
      expect(seen).toEqual([["bold"], []]);
      off();
      editor.destroy();
    });

    it("are discarded when the caret moves (no leak into another block or offset)", () => {
      const element = document.createElement("div");
      document.body.appendChild(element);
      const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
      editor.update((tx) => tx.setSelection(caret("p1", 2)));
      editor.commands.toggleMark("bold");
      editor.update((tx) => tx.setSelection(caret("p2", 2)));
      expect(editor.getActiveMarks()).toEqual([]);
      element.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "W", bubbles: true, cancelable: true }));
      expect(editor.getDoc().blocks[1]?.content).toEqual([{ type: "text", text: "woWrld" }]);

      editor.update((tx) => tx.setSelection(caret("p1", 2)));
      editor.commands.toggleMark("bold");
      editor.update((tx) => tx.setSelection(caret("p1", 3)));
      expect(editor.getActiveMarks()).toEqual([]);
      editor.destroy();
    });

    it("survive a commit that keeps the caret in place and apply to the next typed text", () => {
      const element = document.createElement("div");
      document.body.appendChild(element);
      const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
      editor.update((tx) => tx.setSelection(caret("p1", 5)));
      editor.commands.toggleMark("bold");
      editor.commands.setBlockType("heading", { level: 1 });
      expect(editor.getActiveMarks().map((m) => m.type)).toEqual(["bold"]);
      element.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "Q", bubbles: true, cancelable: true }));
      expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "hello" }, { type: "text", text: "Q", marks: [{ type: "bold" }] }]);
      editor.destroy();
    });
  });
});

describe("canApplyMarks / toggleMark across selection kinds", () => {
  function setup() {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const cell = (id: string, text: string) => ({ id, type: "tableCell", props: {}, content: [{ type: "text" as const, text }] });
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [
      { id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "hello" }] },
      { id: "code", type: "codeBlock", props: { language: "js" }, content: [{ type: "text", text: "const accent = 1;" }] },
      { id: "t1", type: "table", props: {}, children: [
        { id: "r1", type: "tableRow", props: {}, children: [cell("a", "Docs"), cell("b", "120")] },
        { id: "r2", type: "tableRow", props: {}, children: [cell("c", "API"), cell("d", "880")] },
      ] },
    ] } });
    return editor;
  }

  it("sets and clears marks across cells in one undo step", () => {
    const editor = setup();
    editor.update((tx) => tx.setSelection({ type: "cells", tableId: "t1", anchor: [1, 0], focus: [0, 0] }));
    const before = editor.getDoc();
    editor.commands.setMark({ type: "bold" });
    expect(editor.getActiveMarks()).toEqual([{ type: "bold" }]);
    editor.commands.unsetMark("bold");
    expect(editor.getDoc()).toEqual(before);
    editor.commands.undo();
    expect(editor.getActiveMarks()).toEqual([{ type: "bold" }]);
    editor.commands.undo();
    expect(editor.getDoc()).toEqual(before);
    editor.destroy();
  });

  it("aligns just the selected cells", () => {
    const editor = setup();
    editor.update((tx) => tx.setSelection({ type: "cells", tableId: "t1", anchor: [1, 0], focus: [0, 0] }));
    const before = editor.getDoc();
    editor.commands.setTextAlign("right");
    expect(["a", "b", "c", "d"].map((id) => editor.getState().store.records.get(id)?.props.textAlign)).toEqual(["right", undefined, "right", undefined]);
    editor.commands.undo();
    expect(editor.getDoc()).toEqual(before);
    editor.destroy();
  });

  it("is false inside a code block, and Bold there changes nothing", () => {
    const editor = setup();
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "code", offset: 6 }, focus: { blockId: "code", offset: 12 } }));
    expect(editor.canApplyMarks()).toBe(false);
    const before = JSON.stringify(editor.getDoc());
    editor.commands.toggleMark("bold");
    expect(JSON.stringify(editor.getDoc())).toBe(before);
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 0 }, focus: { blockId: "p1", offset: 5 } }));
    expect(editor.canApplyMarks()).toBe(true);
  });

  it("a cells rectangle formats every selected cell and reports the common marks", () => {
    const editor = setup();
    editor.update((tx) => tx.setSelection({ type: "cells", tableId: "t1", anchor: [0, 0], focus: [1, 1] }));
    expect(editor.canApplyMarks()).toBe(true);
    editor.commands.toggleMark("bold");
    const rows = editor.getDoc().blocks[2]!.children!;
    for (const row of rows) for (const c of row.children!) expect(c.content).toEqual([{ type: "text", text: expect.any(String), marks: [{ type: "bold" }] }]);
    expect(editor.getActiveMarks().map((m) => m.type)).toEqual(["bold"]);
  });
});

describe("history after replacing a live DOM selection", () => {
  it("restores the resulting caret on redo before further typing", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
    const first = element.querySelector('[data-id="p1"] [data-jul-editor-content]')!.firstChild!;
    const second = element.querySelector('[data-id="p2"] [data-jul-editor-content]')!.firstChild!;
    window.getSelection()!.setBaseAndExtent(first, 2, second, 3);
    const type = (text: string) => element.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: text, bubbles: true, cancelable: true }));
    type("X");
    type("Y");
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "heXYld" }]);
    editor.commands.undo();
    expect(editor.getDoc().blocks.map((b) => b.content)).toEqual(twoParas().blocks.map((b) => b.content));
    editor.commands.redo();
    type("Z");
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "heXYZld" }]);
    editor.commands.undo();
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "heXYld" }]);
    editor.destroy();
  });
});

describe("block type commands", () => {
  it("does not convert hidden descendants or void blocks in a text selection", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const registry = { ...coreRegistry, blocks: new Map(coreRegistry.blocks).set("toggle", { type: "toggle", content: "inline", children: "any", props: { open: false } } as const) };
    const editor = createEditor({ element, registry, defaultValue: { version: 1, blocks: [
      { id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "above" }] },
      { id: "toggle", type: "toggle", props: {}, content: [{ type: "text", text: "closed" }], children: [{ id: "image", type: "image", props: { src: "https://example.com/a.png" } }, { id: "secret", type: "paragraph", props: {}, content: [{ type: "text", text: "secret" }] }] },
      { id: "z", type: "paragraph", props: {}, content: [{ type: "text", text: "below" }] },
    ] } });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "a", offset: 1 }, focus: { blockId: "z", offset: 2 } }));
    editor.commands.setBlockType("heading", { level: 2 });
    const toggle = editor.getDoc().blocks[1]!;
    expect(toggle.children?.map((b) => b.type)).toEqual(["image", "paragraph"]);
    expect(toggle.children?.[0]?.props.src).toBe("https://example.com/a.png");
    editor.destroy();
  });
  it("changes every block in a reversed text selection and ignores a repeated change", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p2", offset: 3 }, focus: { blockId: "p1", offset: 1 } }));
    editor.commands.setBlockType("heading", { level: 2 });
    expect(editor.getDoc().blocks.map((b) => b.type)).toEqual(["heading", "heading"]);
    editor.commands.setBlockType("heading", { level: 2 });
    editor.commands.undo();
    expect(editor.getDoc().blocks.map((b) => b.type)).toEqual(["paragraph", "paragraph"]);
    editor.destroy();
  });
});

describe("getBlockType across a void", () => {
  it("reports the converted type so the same toolbar button can toggle it back", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const blocks: Block[] = [twoParas().blocks[0]!, { id: "d", type: "divider", props: {} }, twoParas().blocks[1]!];
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks } });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 1 }, focus: { blockId: "p2", offset: 2 } }));
    editor.commands.setBlockType("bulletListItem");
    expect(editor.getDoc().blocks.map((b) => b.type)).toEqual(["bulletListItem", "divider", "bulletListItem"]);
    expect(editor.getBlockType()?.type).toBe("bulletListItem");
    editor.update((tx) => tx.setSelection({ type: "block", ids: ["d"] }));
    expect(editor.getBlockType()?.type).toBe("divider");
    editor.destroy();
  });
});

describe("Tab navigation", () => {
  it("lets Tab leave when no indentation is possible", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 0 }, focus: { blockId: "p1", offset: 0 } }));
    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    editor.destroy();
  });

  it("lets Tab reach a selected chart's controls", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [
      { id: "a", type: "paragraph", props: {}, content: [] }, { id: "chart", type: "chart", props: {} },
    ] } });
    editor.update((tx) => tx.setSelection({ type: "block", ids: ["chart"] }));
    const before = editor.getDoc();
    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(editor.getDoc()).toEqual(before);
    editor.destroy();
  });

  it("does not indent a selection beneath one of its own blocks at the boundary", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: twoParas() });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p2", offset: 3 }, focus: { blockId: "p1", offset: 0 } }));
    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["p1", "p2"]);
    editor.destroy();
  });

  it("indents and outdents all selected siblings in one undoable step", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [
      { id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "a" }] },
      { id: "b", type: "paragraph", props: {}, content: [{ type: "text", text: "b" }] },
      { id: "c", type: "paragraph", props: {}, content: [{ type: "text", text: "c" }] },
    ] } });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "b", offset: 0 }, focus: { blockId: "c", offset: 1 } }));
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(editor.getDoc().blocks[0]?.children?.map((b) => b.id)).toEqual(["b", "c"]);
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["a", "b", "c"]);
    editor.destroy();
  });
});

describe("moving selected blocks", () => {
  it("moves all selected siblings together", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: ["a", "b", "c", "d"].map((id) => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text: id }] })) } });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "b", offset: 0 }, focus: { blockId: "c", offset: 1 } }));
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["a", "d", "b", "c"]);
    editor.commands.undo();
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["a", "b", "c", "d"]);
    editor.destroy();
  });
});

describe("inline input rule formatting", () => {
  it("retains marks active before the shortcut", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [] }] } });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p", offset: 0 }, focus: { blockId: "p", offset: 0 } }));
    editor.commands.toggleMark("italic");
    for (const ch of "**bold**x") element.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: ch, bubbles: true, cancelable: true }));
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "bold", marks: [{ type: "bold" }, { type: "italic" }] }, { type: "text", text: "x", marks: [{ type: "italic" }] }]);
    editor.destroy();
  });
  it("ends the shortcut mark after the closing delimiter", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [] }] } });
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p", offset: 0 }, focus: { blockId: "p", offset: 0 } }));
    for (const ch of "**bold**x") element.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: ch, bubbles: true, cancelable: true }));
    expect(editor.getDoc().blocks[0]?.content).toEqual([{ type: "text", text: "bold", marks: [{ type: "bold" }] }, { type: "text", text: "x" }]);
    editor.destroy();
  });
});

describe("block keyboard selection", () => {
  it("contracts horizontal shift selection without losing its anchor", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [
      { id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "a" }] },
      { id: "v", type: "divider", props: {} }, { id: "b", type: "paragraph", props: {}, content: [{ type: "text", text: "b" }] },
    ] } });
    editor.update((tx) => tx.setSelection({ type: "block", ids: ["v"] }));
    const press = (key: string) => element.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey: true, bubbles: true, cancelable: true }));
    press("ArrowRight");
    expect(editor.getState().selection).toEqual({ type: "block", ids: ["v", "b"] });
    press("ArrowLeft");
    expect(editor.getState().selection).toEqual({ type: "block", ids: ["v"] });
    editor.destroy();
  });

  it("shrinks back toward its anchor when shift direction reverses", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [
      { id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "a" }] },
      { id: "v", type: "divider", props: {} },
      { id: "b", type: "paragraph", props: {}, content: [{ type: "text", text: "b" }] },
    ] } });
    editor.update((tx) => tx.setSelection({ type: "block", ids: ["v"] }));
    const press = (key: string) => element.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey: true, bubbles: true, cancelable: true }));
    press("ArrowDown");
    expect(editor.getState().selection).toEqual({ type: "block", ids: ["v", "b"] });
    press("ArrowUp");
    expect(editor.getState().selection).toEqual({ type: "block", ids: ["v"] });
    editor.destroy();
  });
});

describe("arrow navigation from a void", () => {
  it("enters the first table cell after an image", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [
      { id: "image", type: "image", props: {} },
      { id: "table", type: "table", props: {}, children: [{ id: "row", type: "tableRow", props: {}, children: [{ id: "cell", type: "tableCell", props: {}, content: [{ type: "text", text: "A" }] }] }] },
    ] } });
    editor.update((tx) => tx.setSelection({ type: "block", ids: ["image"] }));
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    expect(editor.getState().selection).toEqual({ type: "text", anchor: { blockId: "cell", offset: 0 }, focus: { blockId: "cell", offset: 0 } });
    editor.destroy();
  });
});

describe("block accessibility", () => {
  it("retains custom plugin accessibility attributes", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const registry = { ...coreRegistry, blocks: new Map(coreRegistry.blocks).set("custom", { type: "custom", content: "inline", children: "none", props: {}, wrapperAttrs: () => ({ role: "heading", "aria-level": "3" }) } as const) };
    const editor = createEditor({ element, registry, defaultValue: { version: 1, blocks: [{ id: "custom", type: "custom", props: {}, content: [{ type: "text", text: "Custom" }] }] } });
    const wrapper = element.querySelector('[data-id="custom"]')!;
    expect(wrapper.getAttribute("role")).toBe("heading");
    expect(wrapper.getAttribute("aria-level")).toBe("3");
    editor.destroy();
  });
  it("exposes heading, list item and table semantics and clears them after conversion", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [
      { id: "h", type: "heading", props: { level: 2 }, content: [{ type: "text", text: "Title" }] },
      { id: "li", type: "bulletListItem", props: {}, content: [{ type: "text", text: "Item" }] },
      { id: "t", type: "table", props: {}, children: [{ id: "r", type: "tableRow", props: {}, children: [{ id: "c", type: "tableCell", props: {}, content: [{ type: "text", text: "Cell" }] }] }] },
    ] } });
    expect(element.querySelector('[data-id="h"]')?.getAttribute("role")).toBe("heading");
    expect(element.querySelector('[data-id="h"]')?.getAttribute("aria-level")).toBe("2");
    expect(element.querySelector('[data-id="li"]')?.getAttribute("role")).toBe("list");
    expect(element.querySelector('[data-id="t"]')?.getAttribute("role")).toBe("table");
    expect(element.querySelector('[data-id="r"]')?.getAttribute("role")).toBe("row");
    expect(element.querySelector('[data-id="c"]')?.getAttribute("role")).toBe("columnheader");
    editor.update((tx) => tx.setProps("t", { headerRow: false }));
    expect(element.querySelector('[data-id="c"]')?.getAttribute("role")).toBe("cell");
    editor.update((tx) => tx.setProps("t", { headerRow: true }));
    expect(element.querySelector('[data-id="c"]')?.getAttribute("role")).toBe("columnheader");
    editor.update((tx) => tx.setType("h", "paragraph"));
    expect(element.querySelector('[data-id="h"]')?.hasAttribute("role")).toBe(false);
    editor.destroy();
  });
});

describe("moving independent selected runs", () => {
  it("indents runs under their own preceding siblings and undoes them together", () => {
    const p = (id: string, children?: Block[]): Block => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text: id }], ...(children ? { children } : {}) });
    const element = document.createElement("div");
    document.body.appendChild(element);
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [p("a", [p("x"), p("y")]), p("b"), p("c")] } });
    editor.update((tx) => tx.setSelection({ type: "block", ids: ["c", "y"] }));
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect(editor.getDoc().blocks[0]?.children?.[0]?.children?.map((b) => b.id)).toEqual(["y"]);
    expect(editor.getDoc().blocks[1]?.children?.map((b) => b.id)).toEqual(["c"]);
    editor.commands.undo();
    expect(editor.getDoc().blocks[0]?.children?.map((b) => b.id)).toEqual(["x", "y"]);
    expect(editor.getDoc().blocks.map((b) => b.id)).toEqual(["a", "b", "c"]);
    editor.destroy();
  });
});

describe("multi-parent structural selections", () => {
  const p = (id: string, children?: Block[]): Block => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text: id }], ...(children ? { children } : {}) });
  function setup(blocks: Block[]) {
    const element = document.createElement("div"); document.body.appendChild(element);
    return { element, editor: createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks } }) };
  }
  it("preserves an exact directional range and avoids expanding it after repeated moves", () => {
    const { editor, element } = setup([p("r"), p("a", [p("x"), p("y")]), p("b"), p("z")]);
    editor.update(tx => tx.setSelection({ type: "text", anchor: { blockId: "b", offset: 1 }, focus: { blockId: "y", offset: 0 } }));
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", ctrlKey: true, metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(editor.getState().selection).toEqual({ type: "block", ids: ["y", "b"] });
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", ctrlKey: true, metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(editor.getState().selection).toEqual({ type: "block", ids: ["y", "b"] });
    expect(editor.getDoc().blocks.map(b => b.id)).toEqual(["r", "a", "b", "z"]);
    editor.commands.undo(); editor.commands.redo();
    expect(editor.getState().selection).toEqual({ type: "block", ids: ["y", "b"] });
    editor.destroy();
  });
  it("promotes selected runs without adopting unselected children", () => {
    const { editor, element } = setup([p("a", [p("x"), p("y"), p("z")]), p("b", [p("u"), p("v")])]);
    editor.update(tx => tx.setSelection({ type: "block", ids: ["y", "v"] }));
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
    expect(editor.getDoc().blocks.map(b => b.id)).toEqual(["a", "y", "b", "v"]);
    expect(editor.getDoc().blocks[0]?.children?.map(b => b.id)).toEqual(["x", "z"]);
    editor.commands.undo(); editor.commands.redo();
    expect(editor.getDoc().blocks.map(b => b.id)).toEqual(["a", "y", "b", "v"]);
    editor.destroy();
  });
  it("allows independent sibling moves inside isolating columns", () => {
    const registry = { ...coreRegistry, blocks: new Map(coreRegistry.blocks)
      .set("columns", { type: "columns", content: "none", children: ["column"], props: {}, isolating: true })
      .set("column", { type: "column", content: "none", children: "any", parent: ["columns"], props: {}, isolating: true }) } as typeof coreRegistry;
    const column = (id: string, children: Block[]): Block => ({ id, type: "column", props: {}, children });
    const element = document.createElement("div"); document.body.appendChild(element);
    const editor = createEditor({ element, registry, defaultValue: { version: 1, blocks: [{ id: "cols", type: "columns", props: {}, children: [column("a", [p("x"), p("y")]), column("b", [p("u"), p("v")])] }, p("end")] } });
    editor.update(tx => tx.setSelection({ type: "block", ids: ["y", "v"] }));
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", ctrlKey: true, metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(editor.getDoc().blocks[0]?.children?.map(b => b.children?.map(c => c.id))).toEqual([["y", "x"], ["v", "u"]]);
    editor.destroy();
  });
});

it("keeps following sibling order when a single outdent cannot adopt all types", () => {
  const registry = { ...coreRegistry, blocks: new Map(coreRegistry.blocks).set("paragraphChildren", { type: "paragraphChildren", content: "inline", children: ["paragraph"], props: {} }) } as typeof coreRegistry;
  const element = document.createElement("div"); document.body.appendChild(element);
  const editor = createEditor({ element, registry, defaultValue: { version: 1, blocks: [
    { id: "a", type: "paragraph", props: {}, content: [], children: [
      { id: "x", type: "paragraphChildren", props: {}, content: [] }, { id: "y", type: "image", props: {} }, { id: "z", type: "paragraph", props: {}, content: [] },
    ] }, { id: "b", type: "paragraph", props: {}, content: [] },
  ] } });
  editor.update(tx => tx.setSelection({ type: "block", ids: ["x"] }));
  editor.commands.outdent();
  expect(editor.getDoc().blocks.map(b => b.id)).toEqual(["a", "x", "y", "z", "b"]);
  editor.destroy();
});

it("deduplicates a selected ancestor without adopting its unselected sibling", () => {
  const p = (id: string, children?: Block[]): Block => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text: id }], ...(children ? { children } : {}) });
  const element = document.createElement("div"); document.body.appendChild(element);
  const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [p("a", [p("x", [p("child")]), p("tail")]), p("end")] } });
  editor.update(tx => tx.setSelection({ type: "block", ids: ["child", "x"] }));
  editor.commands.outdent();
  expect(editor.getDoc().blocks.map(b => b.id)).toEqual(["a", "x", "end"]);
  expect(editor.getDoc().blocks[0]?.children?.map(b => b.id)).toEqual(["tail"]);
  expect(editor.getDoc().blocks[1]?.children?.map(b => b.id)).toEqual(["child"]);
  editor.destroy();
});

it("does not outdent a run past another selected root promoted into its parent", () => {
  const p = (id: string, children?: Block[]): Block => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text: id }], ...(children ? { children } : {}) });
  const element = document.createElement("div"); document.body.appendChild(element);
  const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [p("g", [p("b"), p("c", [p("d")])]), p("end")] } });
  editor.update(tx => tx.setSelection({ type: "block", ids: ["b", "d"] }));
  editor.commands.outdent();
  expect(editor.getDoc().blocks.map(b => b.id)).toEqual(["g", "end"]);
  expect(editor.getDoc().blocks[0]?.children?.map(b => b.id)).toEqual(["b", "c", "d"]);
  expect(editor.getState().selection).toEqual({ type: "block", ids: ["b", "d"] });
  editor.destroy();
});

it("outdents a closed toggle without hiding its following sibling", () => {
  const registry = { ...coreRegistry, blocks: new Map(coreRegistry.blocks).set("toggle", { type: "toggle", content: "inline", children: "any", props: { open: false } }) } as typeof coreRegistry;
  const p = (id: string, children?: Block[]): Block => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text: id }], ...(children ? { children } : {}) });
  const element = document.createElement("div"); document.body.appendChild(element);
  const editor = createEditor({ element, registry, defaultValue: { version: 1, blocks: [p("g", [{ ...p("t", [p("secret")]), type: "toggle" }, p("visible")]), p("end")] } });
  editor.update(tx => tx.setSelection({ type: "block", ids: ["t"] }));
  editor.commands.outdent();
  expect(editor.getDoc().blocks.map(b => b.id)).toEqual(["g", "t", "end"]);
  expect(editor.getDoc().blocks[0]?.children?.map(b => b.id)).toEqual(["visible"]);
  expect(editor.getDoc().blocks[1]?.children?.map(b => b.id)).toEqual(["secret"]);
  editor.destroy();
});

it("preserves an exact text selection including its selected ancestor and descendant", () => {
  const p = (id: string, children?: Block[]): Block => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text: id }], ...(children ? { children } : {}) });
  const element = document.createElement("div"); document.body.appendChild(element);
  const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [p("a"), p("b", [p("c")]), p("d")] } });
  const selection = { type: "text" as const, anchor: { blockId: "c", offset: 1 }, focus: { blockId: "b", offset: 0 } };
  editor.update(tx => tx.setSelection(selection));
  editor.commands.indent();
  expect(editor.getState().selection).toEqual(selection);
  editor.destroy();
});

it("retains an exact directional text range when a moved void needs a trailing cursor slot", () => {
  const element = document.createElement("div"); document.body.appendChild(element);
  const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [
    { id: "divider", type: "divider", props: {} },
    { id: "p", type: "paragraph", props: {}, content: [{ type: "text", text: "p" }] },
    { id: "q", type: "paragraph", props: {}, content: [{ type: "text", text: "q" }] },
  ] } });
  const selection = { type: "text" as const, anchor: { blockId: "q", offset: 1 }, focus: { blockId: "p", offset: 0 } };
  editor.update(tx => tx.setSelection(selection));
  element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", ctrlKey: true, metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  expect(editor.getDoc().blocks.slice(0, 3).map(b => b.id)).toEqual(["p", "q", "divider"]);
  expect(editor.getDoc().blocks).toHaveLength(4);
  expect(editor.getState().selection).toEqual(selection);
  editor.destroy();
});

it("allows sibling reordering in a schema with a restricted child list", () => {
  const registry = { ...coreRegistry, blocks: new Map(coreRegistry.blocks).set("group", { type: "group", content: "inline", children: ["paragraph"], props: {} }) } as typeof coreRegistry;
  const p = (id: string): Block => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text: id }] });
  const element = document.createElement("div"); document.body.appendChild(element);
  const editor = createEditor({ element, registry, defaultValue: { version: 1, blocks: [{ id: "g", type: "group", props: {}, content: [], children: [p("x"), p("y")] }, p("end")] } });
  editor.update(tx => tx.setSelection({ type: "block", ids: ["y"] }));
  element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", ctrlKey: true, metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  expect(editor.getDoc().blocks[0]?.children?.map(b => b.id)).toEqual(["y", "x"]);
  editor.destroy();
});

it("lifts an ancestor and its selected descendant once at an arrow boundary", () => {
  const p = (id: string, children?: Block[]): Block => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text: id }], ...(children ? { children } : {}) });
  const element = document.createElement("div"); document.body.appendChild(element);
  const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [p("a", [p("b", [p("c")]), p("d")]), p("z")] } });
  editor.update(tx => tx.setSelection({ type: "block", ids: ["b", "c"] }));
  element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", ctrlKey: true, metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  expect(editor.getDoc().blocks.map(b => b.id)).toEqual(["b", "a", "z"]);
  expect(editor.getDoc().blocks[0]?.children?.map(b => b.id)).toEqual(["c"]);
  expect(editor.getDoc().blocks[1]?.children?.map(b => b.id)).toEqual(["d"]);
  editor.commands.undo();
  expect(editor.getDoc().blocks[0]?.children?.map(b => b.id)).toEqual(["b", "d"]);
  editor.destroy();
});

it("uses each toggle's live open state when moving selected children", () => {
  const registry = { ...coreRegistry, blocks: new Map(coreRegistry.blocks).set("toggle", { type: "toggle", content: "inline", children: "any", props: { open: false } }) } as typeof coreRegistry;
  const p = (id: string, children?: Block[]): Block => ({ id, type: "paragraph", props: {}, content: [{ type: "text", text: id }], ...(children ? { children } : {}) });
  const element = document.createElement("div"); document.body.appendChild(element);
  const editor = createEditor({ element, registry, defaultValue: { version: 1, blocks: [
    { ...p("a", [p("x"), p("y")]), type: "toggle" }, { ...p("b", [p("u"), p("v")]), type: "toggle" }, p("end"),
  ] } });
  element.querySelector('[data-id="a"]')!.setAttribute("data-jul-editor-open", "true");
  element.querySelector('[data-id="b"]')!.setAttribute("data-jul-editor-open", "false");
  editor.update(tx => tx.setSelection({ type: "block", ids: ["y", "v"] }));
  element.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", ctrlKey: true, metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  expect(editor.getDoc().blocks.map(b => b.children?.map(c => c.id))).toEqual([["y", "x"], ["u", "v"], undefined]);
  editor.destroy();
});

describe("format commands", () => {
  function setup(doc = twoParas()) {
    const element = document.body.appendChild(document.createElement("div"));
    const editor = createEditor({ element, registry: coreRegistry, defaultValue: doc });
    const select = (from: number, to = from, end = "p1") =>
      editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: from }, focus: { blockId: end, offset: to } }));
    const type = (data: string) => element.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data, bubbles: true, cancelable: true }));
    return { editor, select, type };
  }
  const color = (color: string) => ({ type: "textColor", attrs: { color } });
  const link = (href: string) => ({ type: "link", attrs: { href } });

  it("replaces mixed marks across paragraphs and skips code", () => {
    const doc = twoParas();
    const keep = [link("/a"), { type: "comment", attrs: { id: "a" } }, { type: "comment", attrs: { id: "b" } }];
    doc.blocks[0]!.content = [
      { type: "text", text: "ab", marks: [color("red"), ...keep] },
      { type: "text", text: "c", marks: [color("green"), { type: "bold" }] },
    ];
    doc.blocks.splice(1, 0, { id: "c", type: "codeBlock", props: {}, content: [{ type: "text", text: "x" }] });
    const { editor, select } = setup(doc);
    select(1, 2, "p2");
    const before = editor.getDoc();
    editor.commands.setMark(color("blue"));
    const changed = editor.getDoc();
    expect(changed.blocks[0]!.content).toEqual([
      { type: "text", text: "a", marks: [keep[0], color("red"), ...keep.slice(1)] },
      { type: "text", text: "b", marks: [keep[0], color("blue"), ...keep.slice(1)] },
      { type: "text", text: "c", marks: [{ type: "bold" }, color("blue")] },
    ]);
    expect(changed.blocks[1]).toEqual(before.blocks[1]);
    expect(changed.blocks[2]!.content![0]).toEqual({ type: "text", text: "wo", marks: [color("blue")] });
    editor.commands.unsetMark(["textColor", "bold"]);
    expect(editor.getDoc().blocks[0]!.content![1]).toEqual({ type: "text", text: "b", marks: keep });
    expect(editor.getDoc().blocks[0]!.content![2]).toEqual({ type: "text", text: "c" });
    editor.commands.undo();
    expect(editor.getDoc()).toEqual(changed);
    editor.commands.undo();
    expect(editor.getDoc()).toEqual(before);
    editor.destroy();
  });

  it("ignores an unsafe link and keeps the one that is there", () => {
    const doc = twoParas();
    doc.blocks[0]!.content = [{ type: "text", text: "hello", marks: [link("/a")] }];
    const { editor, select } = setup(doc);
    const before = editor.getDoc();
    select(1, 3);
    editor.commands.setMark(link("file:///a"));
    expect(editor.getDoc()).toEqual(before);
    select(2);
    editor.commands.setMark(link("file:///a"));
    expect(editor.getActiveMarks()).toEqual([link("/a")]);
    editor.destroy();
  });

  it("changes stored marks for the next input", () => {
    const { editor, select, type } = setup();
    select(5);
    editor.commands.setMark(color("red"));
    editor.commands.setMark(color("blue"));
    editor.commands.setMark({ type: "bold" });
    editor.commands.unsetMark("bold");
    expect(editor.getActiveMarks()).toEqual([color("blue")]);
    type("!");
    expect(editor.getDoc().blocks[0]!.content![1]).toEqual({ type: "text", text: "!", marks: [color("blue")] });
    editor.destroy();
  });

  it("justifies paragraphs and clears block alignment on left", () => {
    const { editor, select } = setup();
    select(1, 2, "p2");
    editor.commands.setTextAlign("justify");
    expect(editor.getDoc().blocks.map((b) => b.props.textAlign)).toEqual(["justify", "justify"]);
    editor.update((tx) => tx.setSelection({ type: "block", ids: ["p2", "p1"] }));
    editor.commands.setTextAlign("left");
    expect(editor.getDoc().blocks.map((b) => b.props)).toEqual([{}, {}]);
    editor.commands.undo();
    expect(editor.getDoc().blocks.map((b) => b.props.textAlign)).toEqual(["justify", "justify"]);
    editor.destroy();
  });

  it("inserts safe links and leaves following input unlinked", () => {
    const { editor, select, type } = setup();
    select(0);
    editor.commands.setLink("javascript:bad");
    expect(editor.getDoc()).toEqual(twoParas());
    editor.commands.setLink("example.org", "site");
    type("!");
    expect(editor.getDoc().blocks[0]!.content).toEqual([
      { type: "text", text: "site", marks: [link("https://example.org")] },
      { type: "text", text: "!hello" },
    ]);
    select(10);
    editor.commands.setLink("/docs");
    expect(editor.getDoc().blocks[0]!.content!.at(-1)).toEqual({ type: "text", text: "/docs", marks: [link("/docs")] });
    editor.destroy();
  });

  it("edits the linkAt span across marks and links a multi-paragraph range", () => {
    const doc = twoParas();
    const content = doc.blocks[0]!.content = [
      { type: "text", text: "ab", marks: [link("/a")] },
      { type: "text", text: "cd", marks: [{ type: "bold" }, link("/a")] },
      { type: "text", text: "e", marks: [link("/b")] },
    ];
    for (const at of [0, 2, 3, 4]) expect(linkAt(content, at)).toEqual({ from: 0, to: 4, href: "/a" });
    expect(linkAt(content, 6)).toBeNull();
    const { editor, select } = setup(doc);
    select(2);
    editor.commands.setLink("/new");
    expect(editor.getDoc().blocks[0]!.content).toEqual([
      { type: "text", text: "ab", marks: [link("/new")] },
      { type: "text", text: "cd", marks: [{ type: "bold" }, link("/new")] },
      content[2],
    ]);
    select(3, 2, "p2");
    editor.commands.setLink("/both");
    expect(editor.getActiveMarks()).toEqual([link("/both")]);
    editor.destroy();
  });
});
