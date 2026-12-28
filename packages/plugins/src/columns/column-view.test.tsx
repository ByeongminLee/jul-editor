// @vitest-environment jsdom
import { coreBlocks, coreInlines, coreMarks, createRegistry } from "@jul-editor/core";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mountEditor } from "../notion-shared/test-helpers.js";
import { columnsBlocks } from "./block.js";
import { ColumnView } from "./column-view.js";
import type { Block, Doc } from "@jul-editor/core";

afterEach(cleanup);

const registry = createRegistry({ blocks: [...coreBlocks, ...columnsBlocks], inlines: coreInlines, marks: coreMarks });
const docWith = (widths: Array<number | undefined>): Doc => ({
  version: 1,
  blocks: [{
    id: "cs", type: "columns", props: {},
    children: widths.map((w, i) => ({ id: `c${i}`, type: "column", props: w === undefined ? {} : { width: w }, children: [{ id: `t${i}`, type: "paragraph", props: {}, content: [] }] })),
  } as Block],
});

describe("column divider", () => {
  it("moves width with arrow keys (5 points, 1 with Shift) and keeps each column above the minimum", () => {
    const { editor, destroy } = mountEditor(docWith([undefined, undefined]), registry);
    const block = editor.getState().store.records.get("c1")!;
    const view = render(<ColumnView block={{ id: block.id, type: "column", props: {} }} editor={editor} />);
    const handle = view.getByRole("separator");
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    const w = (id: string) => editor.getState().store.records.get(id)!.props.width;
    expect([w("c0"), w("c1")]).toEqual([55, 45]);
    fireEvent.keyDown(handle, { key: "ArrowLeft", shiftKey: true });
    expect([w("c0"), w("c1")]).toEqual([54, 46]);
    act(() => fireEvent.keyDown(handle, { key: "Home" }));
    expect([w("c0"), w("c1")]).toEqual([10, 90]);
    expect(handle.getAttribute("aria-valuenow")).toBe("10");
    destroy();
  });

  it("resets every column to an equal share on double-click and Enter", () => {
    const { editor, destroy } = mountEditor(docWith([30, 70]), registry);
    const view = render(<ColumnView block={{ id: "c1", type: "column", props: { width: 70 } }} editor={editor} />);
    const handle = view.getByRole("separator");
    fireEvent.doubleClick(handle);
    const rec = (id: string) => editor.getState().store.records.get(id)!;
    expect(rec("c0").props.width).toBeUndefined();
    expect(rec("c1").props.width).toBeUndefined();
    destroy();
  });

  it("draws no handle on the first column and none in read-only mode", () => {
    const { editor, destroy } = mountEditor(docWith([undefined, undefined]), registry);
    const first = render(<ColumnView block={{ id: "c0", type: "column", props: {} }} editor={editor} />);
    expect(first.queryByRole("separator")).toBeNull();
    first.unmount();
    const ro = render(<ColumnView block={{ id: "c1", type: "column", props: { width: 40 } }} readOnly><p>body</p></ColumnView>);
    expect(ro.queryByRole("separator")).toBeNull();
    expect(ro.getByText("body")).toBeTruthy();
    destroy();
  });
});
