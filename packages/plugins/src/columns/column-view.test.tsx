// @vitest-environment jsdom
import { coreBlocks, coreInlines, coreMarks, createRegistry } from "@jul-editor/core";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mountEditor } from "../notion-shared/test-helpers.js";
import { columnsBlocks } from "./block.js";
import { COLUMNS_CSS } from "./columns-css.js";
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
  it.each([[30, 70], [20, 30, 50]])("uses flex weights after gaps and stacks on narrow screens (%i)", (...widths) => {
    const columns = docWith(widths).blocks[0]!.children!;
    const view = render(<div data-type="columns"><div data-jul-editor-children="">
      {columns.map((block) => <div key={block.id} data-type="column"><ColumnView block={block} readOnly /></div>)}
    </div></div>);
    const cells = Array.from(view.container.querySelectorAll<HTMLElement>('[data-type="column"]'));
    expect(cells.map((cell) => cell.style.getPropertyValue("--jul-column-weight"))).toEqual(widths.map(String));
    expect(cells.every((cell) => !cell.style.flex)).toBe(true);
    expect(COLUMNS_CSS).toContain("flex:var(--jul-column-weight, 1) 1 0");
    expect(COLUMNS_CSS).toMatch(/@media \(max-width:640px\).*flex:none/);
  });

  it("shares remaining width among unset columns", () => {
    const columns = docWith([40, undefined, undefined]).blocks[0]!.children!;
    const row = (count: number) => <div>{columns.slice(0, count).map((block) => <div key={block.id} data-type="column"><ColumnView block={block} readOnly /></div>)}</div>;
    const view = render(row(3));
    const weights = () => Array.from(view.container.querySelectorAll<HTMLElement>('[data-type="column"]'), (el) => el.style.getPropertyValue("--jul-column-weight"));
    expect(weights()).toEqual(["40", "30", "30"]);
    view.rerender(row(2));
    expect(weights()).toEqual(["40", "60"]);
  });

  it("keeps the third equal column stable during a drag", () => {
    const d = docWith([undefined, undefined, undefined]);
    const m = mountEditor(d, registry);
    const view = render(<div>
      {d.blocks[0]!.children!.map((block) => <div key={block.id} data-type="column"><ColumnView block={block} editor={m.editor} /></div>)}
    </div>);
    const row = view.container.firstElementChild as HTMLElement;
    row.getBoundingClientRect = () => ({ width: 100 }) as DOMRect;
    const handle = view.getAllByRole("separator")[0]!;
    handle.setPointerCapture = () => {};
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 30 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 40 });
    expect(Array.from(row.children, (el) => (el as HTMLElement).style.getPropertyValue("--jul-column-weight"))).toEqual(["43.3", "23.3", "33.3"]);
    fireEvent.pointerUp(handle, { pointerId: 1 });
    m.destroy();
  });

  it("restores both weights on pointercancel without committing the preview", () => {
    const d = docWith([30, 70]);
    const m = mountEditor(d, registry);
    const view = render(<div style={{ columnGap: "20px" }}>
      {d.blocks[0]!.children!.map((block) => <div key={block.id} data-type="column"><ColumnView block={block} editor={m.editor} /></div>)}
    </div>);
    const row = view.container.firstElementChild as HTMLElement;
    row.getBoundingClientRect = () => ({ width: 120 }) as DOMRect;
    const handle = view.getByRole("separator");
    handle.setPointerCapture = () => {};
    const weights = () => Array.from(row.children, (el) => (el as HTMLElement).style.getPropertyValue("--jul-column-weight"));
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 30 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 40 });
    const preview = weights();
    fireEvent.pointerCancel(handle, { pointerId: 1 });
    expect(m.editor.getState().store.records.get("c0")!.props.width).toBe(30);
    expect(preview).toEqual(["40", "60"]);
    expect(weights()).toEqual(["30", "70"]);
    m.destroy();
  });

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
