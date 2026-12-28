// @vitest-environment node
import { coreRegistry, hasMentionResolver } from "@jul-editor/core";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Editor, renderInlineChars, renderPlainContent, toInlineChars } from "./";

it("server-renders a saved document without DOM access or editing controls", () => {
  const html = renderToString(<Editor.View doc={{ version: 1, blocks: [
    { id: "p", type: "paragraph", props: {}, content: [{ type: "text", text: "saved" }] },
  ] }} />);
  expect(html).toContain("saved");
  expect(html).toContain("data-jul-editor-block");
  expect(html).not.toMatch(/contenteditable|<input|<textarea/);
});

it("server-renders resolved mention kinds as pending: no stored name, no resolver shared between requests", () => {
  let calls = 0;
  const html = renderToString(<Editor.View
    doc={{ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [
      { type: "mention", attrs: { kind: "page", id: "1", label: "Private title" } },
      { type: "mention", attrs: { kind: "tag", id: "2", label: "open" } },
    ] }] }}
    mentionKinds={[{ id: "page", renderChip: () => { calls++; return { status: "noAccess" }; } }, { id: "tag" }]}
  />);
  expect(html).not.toContain("Private title");
  expect(html).toContain('data-state="pending"');
  expect(html).toContain("#open");
  expect(calls).toBe(0);
  expect(hasMentionResolver("page")).toBe(false);
});

it("renders long marked runs without per-character serialization", () => {
  const text = "💡".repeat(8000);
  const content = [{ type: "text" as const, text, marks: [{ type: "bold" }, { type: "textColor", attrs: { color: "red" } }] }];
  const stringify = vi.spyOn(JSON, "stringify");
  try {
    const html = renderToString(<Editor.View highlighter={{ highlight: () => { throw new Error("server"); } }}
      doc={{ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content }] }} />);
    expect(html).toContain(text);
    expect(html).toContain("<strong>");
    expect(html).toContain('data-jul-editor-color="red"');
    expect(stringify.mock.calls.length).toBeLessThan(100);
  } finally {
    stringify.mockRestore();
  }
  const mixed = [...content, { type: "mention" as const, attrs: { kind: "plain", id: "m", label: "Name" } }];
  expect(renderToString(<>{renderPlainContent(mixed, coreRegistry)}</>))
    .toBe(renderToString(<>{renderInlineChars(toInlineChars(mixed, coreRegistry), "plain")}</>));
});
