// @vitest-environment node
import { hasMentionResolver } from "@jul-editor/core";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { Editor } from "./";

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
