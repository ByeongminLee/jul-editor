// Column resize (react): keyboard separator, pointer drag as one undo step,
// reset command, and no handle or command in read-only mode.
import type { Doc } from "@jul-editor/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Editor, useEditor } from "..";
import { ResetColumnWidths, TableColumnResizer } from "./";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (globalThis as { __testEditor?: unknown }).__testEditor;
});

function Probe() {
  (globalThis as { __testEditor?: unknown }).__testEditor = useEditor();
  return null;
}
const testEditor = () => (globalThis as { __testEditor?: ReturnType<typeof useEditor> }).__testEditor!;

function doc(prefix = ""): Doc {
  const cell = (id: string, text: string, props: Record<string, number> = {}) => ({ id: prefix + id, type: "tableCell", props, content: [{ type: "text" as const, text }] });
  return {
    version: 1,
    blocks: [
      {
        id: prefix + "t1",
        type: "table",
        props: {},
        children: [
          { id: prefix + "r1", type: "tableRow", props: {}, children: [cell("a1", "A1", { width: 120 }), cell("b1", "B1")] },
          { id: prefix + "r2", type: "tableRow", props: {}, children: [cell("a2", "A2"), cell("b2", "B2")] },
        ],
      },
    ],
  };
}

/** Every element reports the same 100px-wide box, so each column edge is at x=100. */
function fakeRects() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ left: 0, top: 0, right: 100, bottom: 40, width: 100, height: 40, x: 0, y: 0, toJSON() {} }) as DOMRect,
  );
}

function setup(readOnly = false) {
  return render(
    <Editor defaultValue={doc()} readOnly={readOnly}>
      <Editor.Content />
      <Probe />
      <TableColumnResizer />
      <ResetColumnWidths />
    </Editor>,
  );
}

function caretIn(id: string) {
  act(() => {
    const point = { blockId: id, offset: 0 };
    testEditor().update((tx) => tx.setSelection({ type: "text", anchor: point, focus: point }));
  });
}

function widthOf(id: string): number | undefined {
  const b = testEditor().getDoc().blocks[0]!.children!.flatMap((r) => r.children ?? []).find((c) => c.id === id);
  return b?.props.width as number | undefined;
}

beforeEach(() => fakeRects());

describe("column resize handles", () => {
  it("one focusable separator per top-row column, with aria-valuenow and value limits", () => {
    setup();
    caretIn("a1");
    const seps = screen.getAllByRole("separator", { name: /^Resize column [0-9]+$/ });
    expect(seps).toHaveLength(2);
    for (const s of seps) {
      expect(s.getAttribute("tabindex")).toBe("0");
      expect(s.getAttribute("aria-valuemin")).toBe("48");
      expect(s.getAttribute("aria-valuemax")).toBe("1200");
    }
    // a1 has a stored width of 120 in the fixture; b1 has none and starts at its measured 100.
    expect(seps.map((s) => s.getAttribute("aria-valuenow"))).toEqual(["120", "100"]);
  });

  it("arrow keys move the column by 8px (32px with Shift), one undo step per key", () => {
    setup();
    caretIn("a1");
    const first = screen.getAllByRole("separator", { name: /^Resize column [0-9]+$/ })[0]!;
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(widthOf("a1")).toBe(128);
    fireEvent.keyDown(first, { key: "ArrowLeft", shiftKey: true });
    expect(widthOf("a1")).toBe(96);
    act(() => testEditor().commands.undo());
    expect(widthOf("a1")).toBe(128);
  });

  it("keyboard never goes below 48px", () => {
    setup();
    caretIn("a1");
    const first = screen.getAllByRole("separator", { name: /^Resize column [0-9]+$/ })[0]!;
    for (let i = 0; i < 10; i++) fireEvent.keyDown(first, { key: "ArrowLeft", shiftKey: true });
    expect(widthOf("a1")).toBe(48);
  });

  it("a pointer drag is one undo step: the release sets the width, one undo removes it all", () => {
    setup();
    caretIn("b1");
    const sep = screen.getAllByRole("separator", { name: /^Resize column [0-9]+$/ })[1]!;
    fireEvent.pointerDown(sep, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(sep, { clientX: 130, pointerId: 1 });
    fireEvent.pointerMove(sep, { clientX: 160, pointerId: 1 });
    expect(widthOf("b1")).toBeUndefined(); // nothing committed while dragging
    fireEvent.pointerUp(sep, { clientX: 160, pointerId: 1 });
    expect(widthOf("b1")).toBe(160);
    act(() => testEditor().commands.undo());
    expect(widthOf("b1")).toBeUndefined();
  });

  it("Escape during a drag cancels it without a change", () => {
    setup();
    caretIn("b1");
    const sep = screen.getAllByRole("separator", { name: /^Resize column [0-9]+$/ })[1]!;
    fireEvent.pointerDown(sep, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(sep, { clientX: 200, pointerId: 1 });
    fireEvent.keyDown(sep, { key: "Escape" });
    fireEvent.pointerUp(sep, { clientX: 200, pointerId: 1 });
    expect(widthOf("b1")).toBeUndefined();
  });

  it("reset widths clears every column width", () => {
    setup();
    caretIn("a1");
    const first = screen.getAllByRole("separator", { name: /^Resize column [0-9]+$/ })[0]!;
    fireEvent.keyDown(first, { key: "ArrowRight" });
    fireEvent.click(screen.getByRole("button", { name: "Reset column widths" }));
    expect(widthOf("a1")).toBeUndefined();
  });

  it("renders no handle and no reset button in read-only mode", () => {
    setup(true);
    caretIn("a1");
    expect(screen.queryAllByRole("separator", { name: /^Resize column [0-9]+$/ })).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Reset column widths" })).toBeNull();
  });

  it("KO label", () => {
    render(
      <Editor defaultValue={doc()} locale="ko">
        <Editor.Content />
        <Probe />
        <TableColumnResizer />
      </Editor>,
    );
    caretIn("a1");
    expect(screen.getAllByRole("separator", { name: /^열 너비 조절 [0-9]+$/ }).length).toBe(2);
  });
});

it.each(["addColumnBefore", "deleteColumn"] as const)("rejects a stale drag after %s", command => {
  setup();
  caretIn("a1");
  const handle = screen.getAllByRole("separator")[0]!;
  fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 });
  act(() => testEditor().commands[command]());
  const before = testEditor().getDoc();
  fireEvent.pointerUp(handle, { clientX: 180, pointerId: 1 });
  expect(testEditor().getDoc()).toEqual(before);
});

it("numbers column handles and cancels on table change", () => {
  const saved = doc();
  saved.blocks.push(...doc("other-").blocks);
  render(<Editor defaultValue={saved}><Editor.Content /><Probe /><TableColumnResizer /></Editor>);
  caretIn("a1");
  const handle = screen.getByRole("separator", { name: "Resize column 1" });
  fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 });
  caretIn("other-a1");
  const before = testEditor().getDoc();
  fireEvent.pointerUp(handle, { clientX: 180, pointerId: 1 });
  expect(testEditor().getDoc()).toEqual(before);
});
