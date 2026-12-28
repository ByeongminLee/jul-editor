// Server entry checks (node environment, no jsdom).
//  1. Loading "@jul-editor/plugins/blocks" in a fresh node process pulls in no React: a loader hook refuses
//     every React specifier, including transitive ones, so the import would throw.
//  2. A document holding every block type validates with validateWireOps against core + plugin registry.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { attachmentBlock, coreBlocks, coreInlines, coreMarks, createRegistry } from "@jul-editor/core";
import { toHTML } from "@jul-editor/core/serde";
import type { Block } from "@jul-editor/core";
import { describe, expect, it } from "vitest";
import { pluginBlocks } from "./blocks.js";
import { validateWireOps } from "./collaboration/validate.js";
import type { WireOp } from "./collaboration/types.js";

const NO_REACT_LOADER = `
export async function resolve(specifier, context, next) {
  if (/(^|\\/)react(-dom)?(\\/|$)|@jul-editor\\/react/.test(specifier)) throw new Error("React module requested: " + specifier);
  return next(specifier, context);
}`;

describe("server entry without React", () => {
  it("imports in a fresh node process with every React specifier refused", () => {
    const loader = `data:text/javascript,${encodeURIComponent(NO_REACT_LOADER)}`;
    const entry = fileURLToPath(new URL("./blocks.ts", import.meta.url));
    const script = `import(${JSON.stringify(entry)}).then((m) => { console.log("OK " + m.pluginBlocks.length); }).catch((e) => { console.error("FAIL " + e.message); process.exit(1); });`;
    const result = spawnSync(process.execPath, ["--import", "tsx", "--import", `data:text/javascript,${encodeURIComponent(`import { register } from "node:module"; register(${JSON.stringify(loader)});`)}`, "-e", script], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
    });
    expect(result.stderr).not.toContain("React module requested");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(`OK ${pluginBlocks.length}`);
  });

  it("offers the attachment block without React, its src still sanitized", () => {
    const registry = createRegistry({ blocks: [...coreBlocks, ...pluginBlocks, attachmentBlock], inlines: coreInlines, marks: coreMarks });
    const doc = { version: 1, blocks: [{ id: "a", type: "attachment", props: { src: "javascript:alert(1)", name: "report.pdf" } }] };
    expect(toHTML(doc, { registry })).toContain("report.pdf");
    expect(decodeURIComponent(toHTML(doc, { registry }))).not.toContain("javascript:");
  });
});

const text = (t: string) => [{ type: "text" as const, text: t }];
const sample: Block[] = [
  { id: "s-callout", type: "callout", props: { color: "info" }, content: text("note") },
  { id: "s-toggle", type: "toggle", props: { open: true }, content: text("more"), children: [{ id: "s-toggle-p", type: "paragraph", props: {}, content: text("inside") }] },
  { id: "s-toc", type: "toc", props: {} },
  { id: "s-columns", type: "columns", props: {}, children: [
    { id: "s-col1", type: "column", props: { width: 40 }, children: [{ id: "s-col1-p", type: "paragraph", props: {}, content: text("left") }] },
    { id: "s-col2", type: "column", props: {}, children: [{ id: "s-col2-p", type: "paragraph", props: {}, content: text("right") }] },
  ] },
  { id: "s-bookmark", type: "bookmark", props: { url: "https://example.com/doc" } },
  { id: "s-iframe", type: "iframe", props: { url: "https://www.youtube.com/watch?v=abc" } },
  { id: "s-code-ws", type: "codeWorkspace", props: {} },
  { id: "s-pagebreak", type: "pageBreak", props: {} },
  { id: "s-child", type: "child-pages", props: { depth: 2 } },
  { id: "s-include", type: "page-include", props: { pageId: "spec-1" } },
  { id: "s-decision", type: "decision", props: { decided: true }, content: text("ship it") },
  { id: "s-chart", type: "chart", props: { source: { type: "inline", csv: "a,1\nb,2" } } },
  { id: "s-diagram", type: "diagram", props: { code: "flowchart LR\n  A --> B" } },
  { id: "s-table", type: "dataTable", props: { source: { type: "inline", csv: "x,y\n1,2" } } },
];

describe("every block validates on the wire", () => {
  it("accepts one insertBlock per block type, with the plugin registry", () => {
    const registry = createRegistry({ blocks: [...coreBlocks, ...pluginBlocks], inlines: coreInlines, marks: coreMarks });
    const ops: WireOp[] = sample.map((block) => ({ type: "insertBlock", parentId: null, after: null, before: null, block }));
    const result = validateWireOps(ops, { registry });
    expect(result.ok, JSON.stringify(result.ok ? null : result.error)).toBe(true);
  });

  it("refuses the same document when a plugin's blocks are not registered", () => {
    const registry = createRegistry({ blocks: [...coreBlocks], inlines: coreInlines, marks: coreMarks });
    const ops: WireOp[] = [{ type: "insertBlock", parentId: null, after: null, before: null, block: sample[0]! }];
    expect(validateWireOps(ops, { registry }).ok).toBe(false);
  });
});
