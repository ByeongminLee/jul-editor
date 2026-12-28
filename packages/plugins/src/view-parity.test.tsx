// @vitest-environment jsdom
// The read-only view against the editor: every registered block type, with the same renderers, must show the same
// text in the same DOM. The type list comes from coreBlocks + pluginBlocks, so a new block is covered by itself:
// a void type without a renderer below (or a sample that makes it visible) fails.
import { attachmentBlock, coreBlocks, sanitizeUrl } from "@jul-editor/core";
import type { Block, BlockSpec, Doc, Json } from "@jul-editor/core";
import { AttachmentView, createCodeBlockRenderer, defaultRenderers, Editor } from "@jul-editor/react";
import type { ViewRendererProps } from "@jul-editor/react";
import { act, cleanup, render } from "@testing-library/react";
import type { ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, expect, it } from "vitest";
import { pluginBlocks } from "./blocks.js";
import { CodeWorkspaceIDEView } from "./code-workspace/index.js";
import { columnsPlugin } from "./columns/index.js";
import { createConfluenceRenderers } from "./confluence/index.js";
import { pluginRenderers } from "./renderers.js";
import { TocDocProvider } from "./toc/index.js";

const blocks: BlockSpec[] = [...pluginBlocks, attachmentBlock];
const all = [...coreBlocks, ...blocks];
const renderers = {
  ...pluginRenderers,
  ...defaultRenderers,
  ...columnsPlugin.renderers,
  ...createConfluenceRenderers({
    childPages: { load: async () => [{ id: "c", title: "Child page", depth: 1 }] },
    pageInclude: { load: async () => ({ status: "ok", title: "Included", excerpt: "Excerpt" }) },
  }),
  attachment: AttachmentView,
  codeBlock: createCodeBlockRenderer({ languages: [{ value: "ts", label: "TypeScript" }] }),
  codeWorkspace: CodeWorkspaceIDEView,
} satisfies Record<string, ComponentType<ViewRendererProps>>;

/** Props that make a block show something; a type without an entry is rendered with its defaults. */
const PROPS: Record<string, Record<string, Json>> = {
  todoListItem: { checked: true },
  codeBlock: { language: "ts" },
  image: { src: "https://example.com/a.png", caption: "Caption" },
  embed: { provider: "link", url: "https://example.com/post", title: "Post" },
  chart: { source: { type: "inline", csv: "a,1\nb,2" } },
  diagram: { code: "flowchart LR\n  A --> B" },
  dataTable: { source: { type: "inline", csv: "x,y\n1,2" } },
  callout: { color: "info", icon: "\u{1F525}" },
  toggle: { open: true, level: 2 },
  bookmark: { url: "https://example.com/doc" },
  iframe: { url: "https://example.com/page" },
  "page-include": { pageId: "spec-1" },
  decision: { decided: true },
  attachment: { src: "https://example.com/r.pdf", name: "report.pdf", mimeType: "application/pdf", size: 3 },
};

const specOf = (type: string) => all.find((b) => b.type === type)!;
/** A block of `spec` holding text wherever its schema takes any, inside the parents it needs. */
function sample(spec: BlockSpec, prefix = ""): Block {
  const id = `${prefix}${spec.type}`;
  const block: Block = { id, type: spec.type, props: { textAlign: "center", ...PROPS[spec.type] } };
  if (spec.content !== "none") block.content = [{ type: "text", text: `text of ${id}` }];
  if (spec.children === "any") block.children = [{ id: `${id}-p`, type: "paragraph", props: {}, content: [{ type: "text", text: `inside ${id}` }] }, { id: `${id}-empty`, type: "paragraph", props: {}, content: [] }];
  else if (spec.children !== "none") block.children = [0, 1].map((n) => sample(specOf(spec.children[0]!), `${id}${n}-`));
  return block;
}
const docOf = (spec: BlockSpec): Doc => {
  let block = sample(spec);
  for (let parent = spec.parent?.[0]; parent; parent = specOf(parent).parent?.[0]) block = { id: `outer-${parent}`, type: parent, props: {}, children: [block] };
  const heading = (id: string): Block => ({ id, type: "heading", props: { level: 2 }, content: [{ type: "text", text: `Heading ${id}` }] });
  return { version: 1, blocks: [heading("first"), block, heading("last")] }; // ends in text: the editor adds a paragraph after a trailing void
};

const IGNORED = /^data-jul-editor-(focused|label|void|children)$|^data-placeholder$/;
/** What must match: per block, in order, its wrapper's data attributes, its own slots, and the renderer's markup. */
function shape(root: Element) {
  return Array.from(root.querySelectorAll("[data-jul-editor-block]")).map((el) => {
    const slot = (name: string) => el.querySelector(`:scope > [data-jul-editor-${name}]`);
    return {
      data: Object.fromEntries(Array.from(el.attributes).filter((a) => a.name.startsWith("data-") && !IGNORED.test(a.name)).map((a) => [a.name, a.value])),
      // a view's table row is a native <tr> that holds its cells directly
      slots: el.tagName === "TR" || el.getAttribute("data-type") === "tableRow" ? [] : Array.from(el.children).map((c) => c.getAttributeNames().find((n) => /-(content|decoration|children|void)$/.test(n))),
      text: slot("content")?.textContent,
      fillers: slot("content")?.querySelectorAll("br").length,
      chrome: (slot("decoration") ?? slot("void"))?.innerHTML.replace(/_r_\w+_/g, "ID"),
    };
  });
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

it.each(all.map((spec) => [spec.type, spec] as const))("%s: the view shows what the editor shows", async (type, spec) => {
  const doc = docOf(spec);
  const editing = render(<Editor defaultValue={doc} blocks={blocks} renderers={renderers} readOnly><Editor.Content /></Editor>);
  const view = render(<TocDocProvider value={doc}><Editor.View doc={doc} blocks={blocks} renderers={renderers} /></TocDocProvider>);
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });

  const block = view.container.querySelector(`[data-id="${type}"]`)!;
  const texts = JSON.stringify(doc).match(/(text of|inside) [\w-]+/g) ?? [];
  for (const text of texts) expect(view.container.textContent).toContain(text);
  // a void type has no text of its own: its renderer has to put something there
  if (spec.content === "none" && spec.children === "none") expect(block.querySelector("[data-jul-editor-void] > *:not(figure:empty)"), `no renderer output for ${type}`).not.toBeNull();
  expect(shape(view.container)).toEqual(shape(editing.container));
  expect(view.container.querySelector("input, textarea, [contenteditable]:not([contenteditable=false])")).toBeNull();
});

it("server-renders every block type", () => {
  const doc: Doc = { version: 1, blocks: all.filter((s) => !s.parent).map((s) => sample(s)) };
  const html = renderToString(<TocDocProvider value={doc}><Editor.View doc={doc} blocks={blocks} renderers={renderers} /></TocDocProvider>);
  for (const text of JSON.stringify(doc).match(/(text of|inside) [\w-]+/g)!) expect(html).toContain(text);
});

it("the bundled views sanitize a saved document that never went through an editor", () => {
  const src = "javascript:alert(1)";
  expect(sanitizeUrl(src, "image")).toBeNull();
  const doc: Doc = { version: 1, blocks: [
    { id: "i", type: "image", props: { src } }, { id: "a", type: "attachment", props: { src, name: "f" } }, { id: "e", type: "embed", props: { provider: "link", url: src } },
  ] };
  const { container } = render(<Editor.View doc={doc} blocks={blocks} renderers={renderers} />);
  expect(container.innerHTML).not.toContain("javascript:");
});
