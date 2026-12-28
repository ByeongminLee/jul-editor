// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { coreRegistry } from "../model/builtins.js";
import type { Doc } from "../model/types.js";
import { createEditor } from "./editor.js";
import type { Editor } from "./editor.js";

function doc(text = "hello"): Doc {
  return { version: 1, blocks: [{ id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text }] }] };
}

function setup(text = "hello", readOnly = false): { editor: Editor; element: HTMLElement; text: () => string } {
  const element = document.createElement("div");
  document.body.appendChild(element);
  const editor = createEditor({ element, registry: coreRegistry, defaultValue: doc(text), readOnly });
  const text_ = () => editor.getDoc().blocks[0]!.content!.map((i) => ("text" in i ? i.text : "")).join("");
  return { editor, element, text: text_ };
}

function caretAt(editor: Editor, offset: number): void {
  editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset }, focus: { blockId: "p1", offset } }));
}

function keydown(el: HTMLElement, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(ev);
  return ev;
}

function withEvent(el: HTMLElement, type: string, init: EventInit = {}, extra: Record<string, unknown> = {}): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true, ...init });
  for (const [k, v] of Object.entries(extra)) Object.defineProperty(ev, k, { value: v });
  el.dispatchEvent(ev);
  return ev;
}

beforeEach(() => {
  document.body.innerHTML = "";
  Range.prototype.getClientRects ??= (() => []) as unknown as Range["getClientRects"];
  Range.prototype.getBoundingClientRect ??= (() => new DOMRect()) as unknown as Range["getBoundingClientRect"];
});

describe("read-only view: DOM contract", () => {
  it("is contenteditable=false with aria-readonly and focusable, and edit mode is unchanged", () => {
    const { editor, element } = setup("hello", true);
    expect(editor.isReadOnly()).toBe(true);
    expect(element.getAttribute("contenteditable")).toBe("false");
    expect(element.getAttribute("aria-readonly")).toBe("true");
    expect(element.getAttribute("role")).toBe("textbox");
    expect(element.getAttribute("tabindex")).toBe("0");
    editor.destroy();
  });

  it("switching at runtime restores the edit-mode attributes exactly", () => {
    const { editor, element } = setup("hello", false);
    const editAttrs = element.getAttribute("contenteditable");
    expect(editAttrs).toBe("true");
    expect(element.hasAttribute("aria-readonly")).toBe(false);
    expect(element.hasAttribute("tabindex")).toBe(false);
    editor.setReadOnly(true);
    expect(element.getAttribute("contenteditable")).toBe("false");
    editor.setReadOnly(false);
    expect(element.getAttribute("contenteditable")).toBe("true");
    expect(element.hasAttribute("aria-readonly")).toBe(false);
    expect(element.hasAttribute("tabindex")).toBe(false);
    editor.destroy();
  });

  it("keeps the rendered block markup identical between modes", () => {
    const { editor, element } = setup("hello", false);
    const before = element.querySelector("[data-jul-editor-block]")!.outerHTML;
    editor.setReadOnly(true);
    const after = element.querySelector("[data-jul-editor-block]")!.outerHTML;
    expect(after).toBe(before);
    editor.destroy();
  });
});

describe("read-only view: blocked edits", () => {
  it("blocks typed text (beforeinput insertText)", () => {
    const { editor, element, text } = setup("hello", true);
    caretAt(editor, 5);
    const ev = new InputEvent("beforeinput", { inputType: "insertText", data: "x", bubbles: true, cancelable: true });
    element.dispatchEvent(ev);
    expect(text()).toBe("hello");
    expect(ev.defaultPrevented).toBe(true);
    editor.destroy();
  });

  it("blocks Backspace, Enter and Mod+B keydown edits without preventing focus moves", () => {
    const { editor, element, text } = setup("hello", true);
    caretAt(editor, 5);
    keydown(element, "Backspace");
    keydown(element, "Enter");
    keydown(element, "b", { metaKey: true, ctrlKey: true });
    expect(text()).toBe("hello");
    expect(editor.getDoc().blocks).toHaveLength(1);
    editor.destroy();
  });

  it("does not trap Tab (keymap indent is blocked and focus default is left alone)", () => {
    const { editor, element, text } = setup("hello", true);
    caretAt(editor, 5);
    const ev = keydown(element, "Tab");
    expect(ev.defaultPrevented).toBe(false);
    expect(text()).toBe("hello");
    editor.destroy();
  });

  it("blocks paste, cut and drop", () => {
    const { editor, element, text } = setup("hello", true);
    caretAt(editor, 5);
    const paste = withEvent(element, "paste", {}, { clipboardData: { getData: () => "pasted", types: ["text/plain"], files: [] } });
    const cut = withEvent(element, "cut");
    const drop = withEvent(element, "drop", {}, { dataTransfer: { getData: () => "", types: ["text/plain"], files: [] } });
    expect(paste.defaultPrevented).toBe(true);
    expect(cut.defaultPrevented).toBe(true);
    expect(drop.defaultPrevented).toBe(true);
    expect(text()).toBe("hello");
    editor.destroy();
  });

  it("blocks undo and redo commands and history keys", () => {
    const { editor, element, text } = setup("hello", false);
    caretAt(editor, 5);
    editor.update((tx) => tx.replaceContent("p1", 5, 5, [{ type: "text", text: "!" }]));
    expect(text()).toBe("hello!");
    editor.setReadOnly(true);
    editor.commands.undo();
    expect(text()).toBe("hello!");
    keydown(element, "z", { metaKey: true });
    expect(text()).toBe("hello!");
    editor.destroy();
  });

  it("blocks programmatic edits (commands, insertBlock, moveBlockTo) but not selection", () => {
    const { editor, text } = setup("hello", true);
    caretAt(editor, 2);
    editor.commands.setBlockType("heading");
    editor.commands.insertBlock({ id: "x", type: "paragraph", props: {}, content: [] });
    expect(editor.getDoc().blocks).toHaveLength(1);
    expect(editor.getDoc().blocks[0]!.type).toBe("paragraph");
    expect(text()).toBe("hello");
    expect(editor.getState().selection).toMatchObject({ type: "text", anchor: { offset: 2 } });
    editor.destroy();
  });

  it("still allows copy (selection is not blocked)", () => {
    const { editor, element } = setup("hello", true);
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 0 }, focus: { blockId: "p1", offset: 3 } }));
    const setData = vi.fn();
    const ev = withEvent(element, "copy", {}, { clipboardData: { setData, getData: () => "", types: [] } });
    expect(ev.defaultPrevented).toBe(true);
    expect(setData).toHaveBeenCalledWith("text/plain", "hel");
    editor.destroy();
  });
});

describe("read-only view: remote changes and switching", () => {
  it("shows a remote change that arrives while read-only", () => {
    const { editor, element, text } = setup("hello", true);
    editor.applyRemote([{ type: "replaceContent", id: "p1", from: 5, to: 5, inlines: [{ type: "text", text: " world" }] }]);
    expect(text()).toBe("hello world");
    expect(element.textContent).toContain("hello world");
    editor.destroy();
  });

  it("switching while composing lands the composed text once and leaves the model consistent", () => {
    const { editor, element, text } = setup("hello", false);
    caretAt(editor, 5);
    element.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    const content = element.querySelector("[data-jul-editor-content]")!;
    content.firstChild!.textContent = "hello\u3131";
    element.dispatchEvent(new InputEvent("input", { bubbles: true, data: "\u3131", isComposing: true, inputType: "insertCompositionText" }));
    editor.setReadOnly(true);
    expect(editor.isReadOnly()).toBe(true);
    element.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "\u3131" }));
    expect(text()).toBe("hello\u3131");
    keydown(element, "a");
    expect(text()).toBe("hello\u3131");
    editor.destroy();
  });
});

it("ignores format and suggestion commands while locked", () => {
  const { editor } = setup();
  caretAt(editor, 0);
  editor.commands.toggleMark("bold");
  editor.setReadOnly(true);
  const before = editor.getDoc();
  editor.commands.setMark({ type: "italic" });
  editor.commands.unsetMark("bold");
  editor.commands.setTextAlign("center");
  editor.commands.setLink("https://example.org");
  editor.registerSuggestion({ char: "@", onUpdate: vi.fn() });
  expect(editor.openSuggestion("@")).toBe(false);
  expect(editor.getActiveMarks()).toEqual([{ type: "bold" }]);
  expect(editor.getDoc()).toEqual(before);
  editor.destroy();
});
