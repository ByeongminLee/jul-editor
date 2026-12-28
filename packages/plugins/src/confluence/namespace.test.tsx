// @vitest-environment jsdom
import { coreBlocks, coreInlines, coreMarks, createRegistry } from "@jul-editor/core";
import type { Doc, Inline } from "@jul-editor/core";
import { fromHTML, fromMarkdown, toHTML, toMarkdown } from "@jul-editor/core/serde";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mountEditor } from "../notion-shared/test-helpers.js";
import { ChipEditorHost } from "./chips-view.js";
import { chipOf, dateChip, replaceChipAt, statusChip } from "./chips.js";
import { confluenceBlocks } from "./blocks.js";

afterEach(cleanup);
const registry = createRegistry({ blocks: [...coreBlocks, ...confluenceBlocks], inlines: coreInlines, marks: coreMarks });
const host = (kind: string, id: string, label: string): Inline => ({ type: "mention", attrs: { kind, id, label } });

// One document holding a host mention kind "date" and "status" next to real Confluence chips.
const mixed = (): Doc => ({
  version: 1,
  blocks: [{ id: "p", type: "paragraph", props: {}, content: [
    host("date", "2026-12-24", "host date"),
    { type: "text", text: " " },
    dateChip("2026-12-24", "en")!,
    { type: "text", text: " " },
    host("status", "done", "host status"),
    { type: "text", text: " " },
    statusChip("done", "en"),
  ] }],
});

describe("chip namespace: host mention kinds named date or status are never chips", () => {
  it("chipOf reads only the namespaced kinds", () => {
    const [hostDate, , chipDate, , hostStatus, , chipStatus] = mixed().blocks[0]!.content!;
    expect(chipOf(hostDate)).toBeNull();
    expect(chipOf(hostStatus)).toBeNull();
    expect(chipOf(chipDate)?.kind).toBe("confluence.date");
    expect(chipOf(chipStatus)?.kind).toBe("confluence.status");
  });

  it("JSON, HTML and Markdown keep both kinds apart", () => {
    const d = mixed();
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
    const html = toHTML(d, { registry });
    expect(html).toContain('data-kind="date"');
    expect(html).toContain('data-kind="confluence.date"');
    const back = fromHTML(html, { registry }).doc.blocks[0]!.content!;
    expect(back.map((i) => (i as { attrs?: { kind: string } }).attrs?.kind).filter(Boolean)).toEqual(["date", "confluence.date", "status", "confluence.status"]);
    const md = toMarkdown(d, { registry }).markdown;
    expect(md).toContain("host date");
    expect(md).toContain("Dec 24, 2026 (Thu)");
    const mdBack = fromMarkdown(md, { registry }).doc.blocks[0]!.content!;
    expect(chipOf(mdBack.find((i) => (i as { attrs?: { label: string } }).attrs?.label === "Dec 24, 2026 (Thu)"))?.kind).toBe("confluence.date");
  });

  it("a host date mention is not opened by the chip popover and is not replaced by replaceChipAt", () => {
    const { editor, element, destroy } = mountEditor(mixed(), registry);
    const view = render(<ChipEditorHost editor={editor} />);
    const hostEl = element.querySelector<HTMLElement>('[data-mention-kind="date"]')!;
    fireEvent.click(hostEl);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(replaceChipAt(editor, "p", 0, dateChip("2027-01-01", "en")!)).toBe(false);
    destroy();
  });
});
