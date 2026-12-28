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
