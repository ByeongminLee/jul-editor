import type { Doc } from "@jul-editor/core";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Editor, ImageView, useEditor, useReadOnly } from "./";

afterEach(() => {
  cleanup();
  delete (globalThis as { __ro?: unknown }).__ro;
});

function makeDoc(text: string): Doc {
  return { version: 1, blocks: [{ id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text }] }] };
}

function Probe() {
  const editor = useEditor();
  (globalThis as { __ro?: unknown }).__ro = editor;
  return null;
}
function editorOf() {
  return (globalThis as { __ro?: ReturnType<typeof useEditor> }).__ro!;
}
function ReadOnlyProbe({ onValue }: { onValue: (v: boolean) => void }) {
  onValue(useReadOnly());
  return null;
}
function root(container: HTMLElement): HTMLElement {
  return container.querySelector("[data-jul-editor-root]") as HTMLElement;
}
function text(container: HTMLElement): string {
  return root(container).textContent ?? "";
}

function App({ readOnly, text: t = "hello", onValue }: { readOnly?: boolean; text?: string; onValue?: (v: boolean) => void }) {
  return (
    <Editor defaultValue={makeDoc(t)} readOnly={readOnly}>
      <Editor.Content aria-label="doc" />
      <Probe />
      {onValue && <ReadOnlyProbe onValue={onValue} />}
    </Editor>
  );
}

describe("<Editor readOnly>", () => {
  it("renders a non-editable, aria-readonly textbox that is still focusable", () => {
    const { container } = render(<App readOnly />);
    const el = root(container);
    expect(el.getAttribute("contenteditable")).toBe("false");
    expect(el.getAttribute("aria-readonly")).toBe("true");
    expect(el.getAttribute("role")).toBe("textbox");
    expect(el.getAttribute("tabindex")).toBe("0");
  });

  it("blocks typing through the DOM event path", () => {
    const { container } = render(<App readOnly />);
    const ev = new InputEvent("beforeinput", { inputType: "insertText", data: "x", bubbles: true, cancelable: true });
    root(container).dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(text(container)).toBe("hello");
  });

  it("blocks paste and drop", () => {
    const { container } = render(<App readOnly />);
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", { value: { getData: () => "zzz", types: ["text/plain"], files: [] } });
    root(container).dispatchEvent(paste);
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    root(container).dispatchEvent(drop);
    expect(paste.defaultPrevented).toBe(true);
    expect(drop.defaultPrevented).toBe(true);
    expect(text(container)).toBe("hello");
  });

  it("blocks editing keys and leaves Tab free to move focus", () => {
    const { container } = render(<App readOnly />);
    fireEvent.keyDown(root(container), { key: "Backspace" });
    fireEvent.keyDown(root(container), { key: "Enter" });
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    root(container).dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(text(container)).toBe("hello");
  });

  it("switches at runtime without remounting, keeping the same editor and document", () => {
    const { container, rerender } = render(<App />);
    const editorBefore = editorOf();
    const blockBefore = root(container).querySelector("[data-jul-editor-block]")!.outerHTML;
    act(() => {
      editorBefore!.update((tx) => tx.replaceContent("p1", 5, 5, [{ type: "text", text: "!" }]));
    });
    expect(text(container)).toBe("hello!");
    rerender(<App readOnly />);
    expect(editorOf()).toBe(editorBefore);
    expect(root(container).getAttribute("contenteditable")).toBe("false");
    expect(text(container)).toBe("hello!");
    rerender(<App readOnly={false} />);
    expect(editorOf()).toBe(editorBefore);
    expect(root(container).getAttribute("contenteditable")).toBe("true");
    expect(root(container).hasAttribute("aria-readonly")).toBe(false);
    expect(text(container)).toBe("hello!");
    expect(blockBefore).toContain("data-jul-editor-block");
  });

  it("keeps the rendered block markup identical between edit and read-only mode", () => {
    const { container, rerender } = render(<App />);
    const before = root(container).querySelector("[data-jul-editor-block]")!.outerHTML;
    rerender(<App readOnly />);
    expect(root(container).querySelector("[data-jul-editor-block]")!.outerHTML).toBe(before);
  });

  it("exposes the flag through useReadOnly and follows prop changes", () => {
    const seen: boolean[] = [];
    const { rerender } = render(<App readOnly onValue={(v) => seen.push(v)} />);
    rerender(<App readOnly={false} onValue={(v) => seen.push(v)} />);
    expect(seen.at(0)).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });

  it("shows a remote change that arrives while read-only", () => {
    const { container } = render(<App readOnly />);
    act(() => {
      editorOf()!.applyRemote([{ type: "replaceContent", id: "p1", from: 5, to: 5, inlines: [{ type: "text", text: " from peer" }] }]);
    });
    expect(text(container)).toBe("hello from peer");
  });

  it("switching while composing keeps the composed text once and stays consistent", () => {
    const { container, rerender } = render(<App />);
    const el = root(container);
    act(() => {
      editorOf()!.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "p1", offset: 5 }, focus: { blockId: "p1", offset: 5 } }));
    });
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    const content = el.querySelector("[data-jul-editor-content]")!;
    content.firstChild!.textContent = "hello\u3131";
    el.dispatchEvent(new InputEvent("input", { bubbles: true, data: "\u3131", isComposing: true, inputType: "insertCompositionText" }));
    rerender(<App readOnly />);
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "\u3131" }));
    expect(text(container)).toBe("hello\u3131");
    expect(editorOf()!.getDoc().blocks).toHaveLength(1);
  });
});

describe("<Editor readOnly> block chrome", () => {
  it("hides the formatting toolbar", () => {
    const { queryByRole } = render(
      <Editor defaultValue={makeDoc("hello")} readOnly>
        <Editor.Toolbar aria-label="fmt" />
        <Editor.Content />
      </Editor>,
    );
    expect(queryByRole("toolbar")).toBeNull();
  });

  it("shows the toolbar in edit mode", () => {
    const { getByRole } = render(
      <Editor defaultValue={makeDoc("hello")}>
        <Editor.Toolbar aria-label="fmt" />
        <Editor.Content />
      </Editor>,
    );
    expect(getByRole("toolbar")).toBeTruthy();
  });
});

it("undoes keyboard resizing after a read-only switch", () => {
  const saved: Doc = { version: 1, blocks: [{ id: "img", type: "image", props: { src: "x.png", width: 160 } }] };
  const tree = (readOnly: boolean) => <Editor defaultValue={saved} readOnly={readOnly} renderers={{ image: ImageView }}><Editor.Content /><Probe /></Editor>;
  const view = render(tree(false));
  const editor = editorOf();
  act(() => editor.update(tx => tx.setSelection({ type: "block", ids: ["img"] })));
  const handle = () => view.container.querySelector('[data-jul-editor-resize-handle="right"]');
  fireEvent.keyDown(handle()!, { key: "ArrowRight" });
  expect(editor.getDoc().blocks[0]!.props.width).toBe(168);
  view.rerender(tree(true));
  expect(handle()).toBeNull();
  view.rerender(tree(false));
  expect(handle()).toBeTruthy();
  act(() => editor.commands.undo());
  expect(editor.getDoc().blocks[0]!.props.width).toBe(160);
});
