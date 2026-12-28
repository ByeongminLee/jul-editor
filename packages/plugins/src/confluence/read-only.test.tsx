// @vitest-environment jsdom
import { coreBlocks, coreInlines, coreMarks, createRegistry } from "@jul-editor/core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountEditor } from "../notion-shared/test-helpers.js";
import { columnsBlocks } from "../columns/block.js";
import { ColumnView } from "../columns/column-view.js";
import { ChipEditorHost } from "./chips-view.js";
import { statusChip } from "./chips.js";
import { ChildPagesView } from "./child-pages-view.js";
import { confluenceBlocks } from "./blocks.js";
import { DecisionView } from "./decision-view.js";
import { PageIncludeView } from "./page-include-view.js";

afterEach(cleanup);
const registry = createRegistry({ blocks: [...coreBlocks, ...columnsBlocks, ...confluenceBlocks], inlines: coreInlines, marks: coreMarks });
const ok = { load: async () => [{ id: "a", title: "Alpha", depth: 1 }] };

describe("read-only editor: every block control is gone or inert (editor.isReadOnly, no readOnly prop)", () => {
  it("decision toggle is disabled and does not write", () => {
    const { editor, destroy } = mountEditor({ version: 1, blocks: [{ id: "d", type: "decision", props: {}, content: [] }] }, registry);
    editor.setReadOnly(true);
    const updateProps = vi.fn();
    const view = render(<DecisionView block={{ id: "d", type: "decision", props: {} }} editor={editor} updateProps={updateProps} />);
    const button = view.getByRole("button");
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(button);
    expect(updateProps).not.toHaveBeenCalled();
    destroy();
  });

  it("child pages depth is shown as text, not a select", async () => {
    const { editor, destroy } = mountEditor({ version: 1, blocks: [] }, registry);
    editor.setReadOnly(true);
    const view = render(<ChildPagesView block={{ id: "cp", type: "child-pages", props: { depth: 2 } }} editor={editor} adapter={ok} updateProps={vi.fn()} />);
    expect(view.queryByRole("combobox")).toBeNull();
    expect(view.getByText("Level 2")).toBeTruthy();
    destroy();
  });

  it("page include has no ID form", () => {
    const { editor, destroy } = mountEditor({ version: 1, blocks: [] }, registry);
    editor.setReadOnly(true);
    const view = render(<PageIncludeView block={{ id: "pi", type: "page-include", props: { pageId: "p" } }} editor={editor} adapter={{ load: async () => ({ status: "forbidden" as const }) }} updateProps={vi.fn()} />);
    expect(view.container.querySelector("input")).toBeNull();
    destroy();
  });

  it("page include with no id renders nothing for a reader (no hint, no empty box)", () => {
    const { editor, destroy } = mountEditor({ version: 1, blocks: [{ id: "pi", type: "page-include", props: {} }] }, registry);
    editor.setReadOnly(true);
    const view = render(<PageIncludeView block={{ id: "pi", type: "page-include", props: {} }} editor={editor} adapter={{ load: async () => ({ status: "forbidden" as const }) }} updateProps={vi.fn()} />);
    expect(view.container.innerHTML).toBe("");
    destroy();
  });

  it("column divider is not drawn", () => {
    const { editor, destroy } = mountEditor({ version: 1, blocks: [{ id: "cs", type: "columns", props: {}, children: [
      { id: "c0", type: "column", props: {}, children: [] },
      { id: "c1", type: "column", props: {}, children: [] },
    ] }] }, registry);
    editor.setReadOnly(true);
    const view = render(<ColumnView block={{ id: "c1", type: "column", props: {} }} editor={editor} />);
    expect(view.queryByRole("separator")).toBeNull();
    destroy();
  });

  it("chip click does not open the popover", () => {
    const { editor, element, destroy } = mountEditor({ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [statusChip("done", "en")] }] }, registry);
    editor.setReadOnly(true);
    const view = render(<ChipEditorHost editor={editor} />);
    fireEvent.click(element.querySelector<HTMLElement>('[data-mention-kind="confluence.status"]')!);
    expect(view.queryByRole("dialog")).toBeNull();
    destroy();
  });
});
