// @vitest-environment jsdom
import { coreBlocks, coreInlines, coreMarks, createRegistry, newId } from "@jul-editor/core";
import type { Block, Doc } from "@jul-editor/core";
import { fromHTML, fromMarkdown, toHTML, toMarkdown } from "@jul-editor/core/serde";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { columnsBlocks, effectiveWidths, MIN_COLUMN_WIDTH, resizeAt } from "../columns/index.js";
import { childPagesBlock, dateChip, dateSlashItem, formatDateLabel, statusChip, confluenceBlocks, STATUS_IDS, parseIsoDate } from "./blocks.js";
import { ChildPagesView } from "./child-pages-view.js";
import { createConfluenceRenderers, confluencePlugin } from "./index.js";
import { PageIncludeView } from "./page-include-view.js";
import { DecisionView } from "./decision-view.js";
import { PAGE_ID_PATTERN, readPageId } from "./page-include.js";
import type { PageIncludeAdapter, PageIncludeResult } from "./page-include.js";
import type { ChildPagesAdapter } from "./child-pages.js";

afterEach(cleanup);

const registry = createRegistry({ blocks: [...coreBlocks, ...columnsBlocks, ...confluenceBlocks], inlines: coreInlines, marks: coreMarks });
const docOf = (blocks: Block[]): Doc => ({ version: 1, blocks });
const para = (id: string, content: Block["content"] = []): Block => ({ id, type: "paragraph", props: {}, content });

describe("chips: labels and validation", () => {
  it("formats the date in Korean and English with the right weekday (2026-12-24 is a Thursday)", () => {
    expect(formatDateLabel("2026-12-24", "ko")).toBe("2026년 12월 24일 (목)");
    expect(formatDateLabel("2026-12-24", "en")).toBe("Dec 24, 2026 (Thu)");
  });

  it("rejects impossible or malformed dates", () => {
    expect(parseIsoDate("2026-02-30")).toBeNull();
    expect(parseIsoDate("2026-1-5")).toBeNull();
    expect(dateChip("2026-13-01")).toBeNull();
  });

  it("the date slash item inserts today's date as a real date chip", () => {
    const block = dateSlashItem().create();
    const chip = block.content![0]!;
    expect(chip).toMatchObject({ type: "mention", attrs: { kind: "confluence.date" } });
    expect(parseIsoDate((chip as { attrs: { id: string } }).attrs.id)).not.toBeNull();
  });

  it("builds status chips with five ids and a visible label in the chosen locale", () => {
    expect(STATUS_IDS).toHaveLength(5);
    expect(statusChip("in-progress", "ko")).toEqual({ type: "mention", attrs: { kind: "confluence.status", id: "in-progress", label: "진행 중" } });
    expect(statusChip("blocked")).toMatchObject({ attrs: { label: "Blocked" } });
  });
});

describe("chips and blocks: JSON, HTML and Markdown round trip", () => {
  const sample = docOf([
    para("p1", [{ type: "text", text: "Launch " }, statusChip("done", "en"), { type: "text", text: " on " }, dateChip("2026-12-24", "en")!]),
    { id: "c", type: "child-pages", props: { depth: 2 } },
    { id: "i", type: "page-include", props: { pageId: "abc-123" } },
    { id: "d", type: "decision", props: { decided: true }, content: [{ type: "text", text: "Use Postgres" }] },
    { id: "cs", type: "columns", props: {}, children: [
      { id: "c1", type: "column", props: { width: 30 }, children: [para("x", [{ type: "text", text: "left" }])] },
      { id: "c2", type: "column", props: {}, children: [para("y", [{ type: "text", text: "right" }])] },
    ] },
  ]);

  it("keeps HTML lossless for the chips, blocks and column widths", () => {
    const html = toHTML(sample, { registry });
    const back = fromHTML(html, { registry }).doc;
    expect(back.blocks[0]!.content).toEqual(sample.blocks[0]!.content);
    expect(back.blocks[1]!.props).toEqual({ depth: 2 });
    expect(back.blocks[2]!.props).toEqual({ pageId: "abc-123" });
    expect(back.blocks[3]!.props).toEqual({ decided: true });
    expect(back.blocks[4]!.children![0]!.props).toEqual({ width: 30 });
    expect(back.blocks[4]!.children![1]!.props).toEqual({});
  });

  it("keeps Markdown text for chips and the state of the blocks", () => {
    const md = toMarkdown(sample, { registry }).markdown;
    expect(md).toContain("Launch");
    expect(md).toContain("Done");
    expect(md).toContain("Dec 24, 2026 (Thu)");
    expect(md).toContain("[Child pages depth=2]");
    expect(md).toContain("[Include page abc-123]");
    expect(md).toContain("[DECIDED] Use Postgres");
    const back = fromMarkdown(md, { registry }).doc;
    expect(back.blocks.find((b) => b.type === "child-pages")!.props).toEqual({ depth: 2 });
    expect(back.blocks.find((b) => b.type === "page-include")!.props).toEqual({ pageId: "abc-123" });
    expect(back.blocks.find((b) => b.type === "decision")).toMatchObject({ props: { decided: true }, content: [{ type: "text", text: "Use Postgres" }] });
  });

  it("opens an older document that has no width or state props", () => {
    const old = docOf([{ id: "cs", type: "columns", props: {}, children: [{ id: "c1", type: "column", props: {}, children: [para("a")] }, { id: "c2", type: "column", props: {}, children: [para("b")] }] }]);
    const back = fromHTML(toHTML(old, { registry }), { registry }).doc;
    expect(back.blocks[0]!.children!.map((c) => c.props)).toEqual([{}, {}]);
  });

  it("ignores an invalid page id in HTML instead of storing it", () => {
    const back = fromHTML('<div data-jul-editor-type="page-include" data-page-id="x y/../z"></div>', { registry }).doc;
    expect(back.blocks[0]!.props).toEqual({});
    expect(readPageId({ pageId: "a/b" })).toBe("");
    expect(PAGE_ID_PATTERN.test("abc_DEF-09")).toBe(true);
  });

  it("exposes the specs and the plugin bundle", () => {
    expect(childPagesBlock.type).toBe("child-pages");
    expect(confluencePlugin.slashItems.length).toBeGreaterThan(5);
    expect(confluencePlugin.slashItems.every((s) => s.keywords.some((k) => /[가-힣]/.test(k)))).toBe(true);
  });
});

describe("columns: widths", () => {
  it("gives unset columns an equal share and normalizes stored ones to 100", () => {
    expect(effectiveWidths([undefined, undefined, undefined])).toEqual([33.3, 33.3, 33.3]);
    expect(effectiveWidths([30, 70])).toEqual([30, 70]);
    expect(effectiveWidths([30, 30])).toEqual([50, 50]);
    expect(effectiveWidths([undefined, 70])).toEqual([30, 70]);
  });

  it("moves width only between the two neighbours and respects the minimum", () => {
    expect(resizeAt([50, 50], 1, 10)).toEqual([60, 40]);
    expect(resizeAt([50, 50], 1, -100)).toEqual([MIN_COLUMN_WIDTH, 100 - MIN_COLUMN_WIDTH]);
    expect(resizeAt([50, 25, 25], 2, 5)).toEqual([50, 30, 20]);
    expect(resizeAt([50, 50], 0, 5)).toEqual([50, 50]);
  });
});

describe("child pages view", () => {
  const items = [
    { id: "a", title: "Alpha", depth: 1, href: "/p/a" },
    { id: "b", title: "Beta", depth: 2 },
    { id: "c", title: "Gamma", depth: 3, href: "javascript:alert(1)" },
  ];
  const block = { id: "cp", type: "child-pages", props: {} };

  it("shows loading, then the list filtered by depth", async () => {
    const adapter: ChildPagesAdapter = { load: vi.fn(async () => items) };
    const { container, findByText, queryByText } = render(<ChildPagesView block={block} adapter={adapter} />);
    expect(container.querySelector('[data-child-pages-status="loading"]')).not.toBeNull();
    await findByText("Alpha");
    expect(queryByText("Beta")).toBeNull();
    expect(adapter.load).toHaveBeenCalledWith("cp", expect.any(AbortSignal));
  });

  it("shows the empty state and refuses unsafe hrefs", async () => {
    const empty = render(<ChildPagesView block={block} adapter={{ load: async () => [] }} />);
    await waitFor(() => expect(empty.container.querySelector('[data-child-pages-status="empty"]')).not.toBeNull());
    cleanup();
    const { findByText, container } = render(<ChildPagesView block={{ ...block, props: { depth: 3 } }} adapter={{ load: async () => items }} />);
    await findByText("Gamma");
    expect(container.querySelector('a[href^="javascript"]')).toBeNull();
  });

  it("shows an error with a retry that reloads", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(items);
    const { findByRole, findByText } = render(<ChildPagesView block={block} adapter={{ load }} />);
    const retry = await findByRole("button", { name: "Retry" });
    fireEvent.click(retry);
    await findByText("Alpha");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("offers the depth as text, not color", () => {
    const { getByLabelText } = render(<ChildPagesView block={block} adapter={{ load: async () => [] }} updateProps={vi.fn()} />);
    expect(getByLabelText("Depth")).toBeTruthy();
  });
});

describe("page include view", () => {
  const block = { id: "pi", type: "page-include", props: { pageId: "p2" } };
  const ok: PageIncludeResult = { status: "ok", title: "Spec", excerpt: "Plain excerpt" };

  it("refuses a self include without calling the adapter", () => {
    const load = vi.fn<PageIncludeAdapter["load"]>();
    const { getByRole } = render(<PageIncludeView block={{ ...block, props: { pageId: "me" } }} adapter={{ load }} currentPageId="me" />);
    expect(load).not.toHaveBeenCalled();
    expect(getByRole("status").textContent).toBe("A page cannot include itself");
  });

  it("shows the excerpt as text", async () => {
    const { findByText } = render(<PageIncludeView block={block} adapter={{ load: async () => ok }} />);
    expect((await findByText("Plain excerpt")).tagName).toBe("P");
  });

  it.each([
    ["forbidden", "You do not have permission to view this page"],
    ["cycle", "Circular include, not shown"],
    ["not-found", "Page not found"],
  ] as const)("shows the %s state in text", async (status, message) => {
    const { findByText } = render(<PageIncludeView block={block} adapter={{ load: async () => ({ status }) }} />);
    expect(await findByText(message)).toBeTruthy();
  });

  it("passes the current page id as the origin and never recurses", async () => {
    const load = vi.fn(async () => ok);
    render(<PageIncludeView block={block} adapter={{ load }} currentPageId="home" />);
    await waitFor(() => expect(load).toHaveBeenCalledWith("p2", expect.any(AbortSignal), "home"));
  });

  it("rejects an invalid id in the form", () => {
    const updateProps = vi.fn();
    const { getByLabelText, getByRole } = render(<PageIncludeView block={block} adapter={{ load: async () => ok }} updateProps={updateProps} />);
    fireEvent.change(getByLabelText("Page ID"), { target: { value: "bad/id" } });
    expect(getByRole("button", { name: "Apply" })).toHaveProperty("disabled", true);
    fireEvent.change(getByLabelText("Page ID"), { target: { value: "good-1" } });
    act(() => fireEvent.click(getByRole("button", { name: "Apply" })));
    expect(updateProps).toHaveBeenCalledWith({ pageId: "good-1" });
  });
});

describe("decision view and renderers", () => {
  it("toggles through updateProps and is disabled when read-only", () => {
    const updateProps = vi.fn();
    const { getByRole, rerender } = render(<DecisionView block={{ id: "d", type: "decision", props: {} }} updateProps={updateProps} locale="en" />);
    fireEvent.click(getByRole("button", { name: /Open/ }));
    expect(updateProps).toHaveBeenCalledWith({ decided: true });
    rerender(<DecisionView block={{ id: "d", type: "decision", props: {} }} updateProps={updateProps} readOnly />);
    expect(getByRole("button", { name: /Open/ }).hasAttribute("disabled")).toBe(true);
  });

  it("builds adapter-backed renderers only when adapters are given", () => {
    expect(Object.keys(createConfluenceRenderers({})).sort()).toEqual(["decision"]);
    const r = createConfluenceRenderers({ childPages: { load: async () => [] }, pageInclude: { load: async () => ({ status: "not-found" }) } });
    expect(Object.keys(r).sort()).toEqual(["child-pages", "decision", "page-include"]);
  });
});

it("uses fresh ids for created blocks", () => {
  expect(newId()).not.toBe(newId());
});
