// @vitest-environment jsdom
import { coreBlocks, coreInlines, coreMarks, createRegistry } from "@jul-editor/core";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mountEditor } from "../notion-shared/test-helpers.js";
import { ChipEditorHost } from "./chips-view.js";
import { dateChip, statusChip } from "./chips.js";
import { confluenceBlocks } from "./blocks.js";

afterEach(cleanup);

const registry = createRegistry({ blocks: [...coreBlocks, ...confluenceBlocks], inlines: coreInlines, marks: coreMarks });

describe("chip popover", () => {
  it("changes only the middle of three consecutive status chips", () => {
    const content = [statusChip("done", "ko"), statusChip("blocked", "ko"), statusChip("at-risk", "ko")];
    const m = mountEditor({ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content }] }, registry);
    const view = render(<ChipEditorHost editor={m.editor} locale="ko" />);
    fireEvent.click(m.element.querySelector('[data-mention-id="blocked"]')!);
    fireEvent.click(view.getByRole("option", { name: "진행 중" }));
    expect(m.editor.getDoc().blocks[0]!.content).toEqual([content[0], statusChip("in-progress", "ko"), content[2]]);
    m.destroy();
  });

  it("edits adjacent chips by model offset after long mentions and emoji", () => {
    const content = [
      { type: "text", text: "앞🙂" }, { type: "mention", attrs: { kind: "person", id: "1", label: "A long display name" } },
      statusChip("done", "ko"), statusChip("blocked", "ko"), statusChip("at-risk", "ko"), dateChip("2026-12-24")!, { type: "text", text: "뒤🙂" },
    ];
    const m = mountEditor({ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content }] }, registry);
    const view = render(<ChipEditorHost editor={m.editor} locale="ko" />);
    fireEvent.click(m.element.querySelector('[data-mention-id="blocked"]')!);
    fireEvent.click(view.getByRole("option", { name: "진행 중" }));
    fireEvent.click(m.element.querySelector('[data-mention-kind="confluence.date"]')!);
    fireEvent.change(view.container.querySelector("input")!, { target: { value: "2027-01-01" } });
    expect(m.editor.getDoc().blocks[0]!.content).toEqual([
      ...content.slice(0, 3), statusChip("in-progress", "ko"), content[4], dateChip("2027-01-01", "ko"), content[6],
    ]);
    m.destroy();
  });

  it("skips a chip replaced remotely while the popover is open", () => {
    const m = mountEditor({ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [statusChip("blocked")] }] }, registry);
    const view = render(<ChipEditorHost editor={m.editor} />);
    fireEvent.click(m.element.querySelector("[data-mention-kind]")!);
    m.editor.applyRemote([{ type: "replaceContent", id: "p", from: 0, to: 1, inlines: [statusChip("at-risk")] }]);
    fireEvent.click(view.getByRole("option", { name: "Done" }));
    expect(m.editor.getDoc().blocks[0]!.content).toEqual([statusChip("at-risk")]);
    m.destroy();
  });

  it("keeps keys on a focused chip away from the editor's own selection, and Escape closes from anywhere", () => {
    const m = mountEditor({ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [statusChip("done")] }, { id: "q", type: "paragraph", props: {}, content: [{ type: "text", text: "keep" }] }] }, registry);
    const view = render(<ChipEditorHost editor={m.editor} />);
    m.editor.update((tx) => tx.setSelection({ type: "block", ids: ["q"] }));
    const chip = view.getByRole("button", { name: "Done" });
    fireEvent.keyDown(chip, { key: "Delete" });
    fireEvent.keyDown(chip, { key: "Backspace", metaKey: true });
    expect(JSON.stringify(m.editor.getDoc())).toContain("keep");
    fireEvent.click(chip);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(view.queryByRole("dialog")).toBeNull();
    m.destroy();
  });

  it("opens chips by keyboard, moves between options and restores focus", () => {
    const m = mountEditor({ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [statusChip("in-progress"), dateChip("2026-12-24")!] }] }, registry);
    const view = render(<ChipEditorHost editor={m.editor} />);
    const chip = view.getByRole("button", { name: "In progress" });
    expect(chip.tabIndex).toBe(0);
    chip.focus();
    fireEvent.keyDown(chip, { key: "Enter" });
    expect(document.activeElement).toBe(view.getByRole("option", { selected: true }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(view.getByRole("option", { name: "Done" }));
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(document.activeElement).toBe(view.getByRole("button", { name: "Done" }));
    const date = m.element.querySelector<HTMLElement>('[data-mention-kind="confluence.date"]')!;
    fireEvent.keyDown(date, { key: " " });
    fireEvent.keyDown(view.container.querySelector("input")!, { key: "Escape" });
    expect(document.activeElement).toBe(date);
    fireEvent.keyDown(date, { key: "Enter" });
    fireEvent.change(view.container.querySelector("input")!, { target: { value: "2027-01-01" } });
    expect(document.activeElement).toBe(view.getByRole("button", { name: /2027/ }));
    view.rerender(<ChipEditorHost editor={m.editor} readOnly />);
    expect(view.queryByRole("button")).toBeNull();
    fireEvent.keyDown(m.element.querySelector("[data-mention-kind]")!, { key: "Enter" });
    expect(view.queryByRole("dialog")).toBeNull();
    m.destroy();
  });

  it("opens on a status chip click and writes the chosen status through the store", () => {
    const { editor, element, destroy } = mountEditor({
      version: 1,
      blocks: [{ id: "p1", type: "paragraph", props: {}, content: [{ type: "text", text: "Task " }, statusChip("in-progress", "en")] }],
    }, registry);
    const view = render(<ChipEditorHost editor={editor} locale="en" />);
    const chip = element.querySelector<HTMLElement>('[data-mention-kind="confluence.status"]')!;
    expect(chip.textContent).toBe("In progress");
    fireEvent.click(chip);
    const done = view.getByRole("option", { name: "Done" });
    act(() => fireEvent.click(done));
    const after = editor.getState().store.records.get("p1")!.content!;
    expect(after[1]).toMatchObject({ type: "mention", attrs: { kind: "confluence.status", id: "done", label: "Done" } });
    expect(after[0]).toMatchObject({ type: "text", text: "Task " });
    destroy();
  });

  it("changes a date chip from a date input and keeps the weekday label in sync", () => {
    const { editor, element, destroy } = mountEditor({
      version: 1,
      blocks: [{ id: "p2", type: "paragraph", props: {}, content: [dateChip("2026-12-24", "en")!] }],
    }, registry);
    const view = render(<ChipEditorHost editor={editor} locale="ko" />);
    fireEvent.click(element.querySelector<HTMLElement>('[data-mention-kind="confluence.date"]')!);
    const input = view.container.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(input.value).toBe("2026-12-24");
    act(() => fireEvent.change(input, { target: { value: "2027-01-01" } }));
    const rec = editor.getState().store.records.get("p2")!;
    expect(rec.content![0]).toMatchObject({ attrs: { kind: "confluence.date", id: "2027-01-01", label: "2027년 1월 1일 (금)" } });
    destroy();
  });

  it("lets a class override popover stacking and position", () => {
    const m = mountEditor({ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [statusChip("done")] }] }, registry);
    const view = render(<><style>{".custom { z-index: 7; position: absolute; }"}</style><ChipEditorHost editor={m.editor} /></>);
    fireEvent.click(m.element.querySelector("[data-mention-kind]")!);
    const popover = view.getByRole("dialog");
    expect(getComputedStyle(popover).zIndex).toBe("1000");
    popover.className = "custom";
    expect(getComputedStyle(popover).zIndex).toBe("7");
    expect(getComputedStyle(popover).position).toBe("absolute");
    m.destroy();
  });

  it("drops an open popover when editing is disabled", () => {
    const m = mountEditor({ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [statusChip("done")] }] }, registry);
    const view = render(<ChipEditorHost editor={m.editor} />);
    fireEvent.click(m.element.querySelector("[data-mention-kind]")!);
    view.rerender(<ChipEditorHost editor={m.editor} readOnly />);
    view.rerender(<ChipEditorHost editor={m.editor} />);
    expect(view.queryByRole("dialog")).toBeNull();
    m.destroy();
  });

  it("never opens for a read-only editor", () => {
    const { editor, element, destroy } = mountEditor({
      version: 1,
      blocks: [{ id: "p3", type: "paragraph", props: {}, content: [statusChip("done", "en")] }],
    }, registry);
    const view = render(<ChipEditorHost editor={editor} readOnly />);
    fireEvent.click(element.querySelector<HTMLElement>('[data-mention-kind="confluence.status"]')!);
    expect(view.queryByRole("dialog")).toBeNull();
    destroy();
  });
});
