import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { coreRegistry, fromDoc, normalizeDoc } from "@jul-editor/core";
import { describe, expect, it } from "vitest";
import * as server from "./server.js";
import { createAuthority } from "./server.js";
import type { CollabMessage, WireOp } from "./types.js";

const here = dirname(fileURLToPath(import.meta.url));

/** Relative import graph of a module, walked statically (no execution). */
function importGraph(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [resolve(entry)];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/(?:import|export)[^"';]*?from\s+"([^"]+)"/g)) {
      const spec = m[1]!;
      if (spec.startsWith(".")) queue.push(resolve(dirname(file), spec.replace(/\.js$/, ".ts")));
    }
  }
  return [...seen];
}

describe("collaboration/server entry", () => {
  it("exports only the authority, apply, transform and wire functions", () => {
    expect(Object.keys(server).sort()).toEqual(
      ["DEFAULT_WIRE_LIMITS", "applyWireOps", "createAuthority", "diffStores", "mapPoint", "mapSelectionOver", "resolveWireOp", "transformLists", "validateWireOps"].sort(),
    );
  });

  it("does not reach React, directly or through its own modules", () => {
    for (const file of importGraph(join(here, "server.ts"))) {
      const src = readFileSync(file, "utf8");
      expect(src, file).not.toMatch(/from\s+"react(-dom)?(\/[^"]*)?"/);
      expect(src, file).not.toMatch(/from\s+"\.\/(client|collab-avatars|use-collaboration|remote-cursors|index)\.js"/);
    }
  });
});

describe("createAuthority refuses untrusted ops", () => {
  const registry = coreRegistry;
  const start = () => createAuthority({ registry, doc: { version: 1, blocks: [{ id: "root", type: "paragraph", props: {}, content: [] }] } });
  const evilOps: WireOp[] = [{ type: "insertBlock", parentId: null, after: "root", before: null, block: { id: "evil", type: "evil", props: {} } }];

  it("does not apply an unknown block and resyncs the sender", () => {
    const a = start();
    const msg: CollabMessage = { from: "mallory", t: "ops", base: 0, batch: 1, ops: evilOps };
    const out = a.handle(msg);
    expect(a.getVersion()).toBe(0);
    expect(out).toEqual([expect.objectContaining({ t: "snapshot", to: "mallory" })]);
    expect(JSON.stringify(a.snapshot().doc)).not.toContain("evil");
  });

  it("submit returns null for an unsafe link and leaves the store unchanged", () => {
    const a = start();
    const ops: WireOp[] = [{ type: "replaceContent", id: "root", from: 0, to: 0, inlines: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }];
    expect(a.submit("bob", 0, 1, ops)).toBeNull();
    expect(a.getVersion()).toBe(0);
  });

  it("still sequences a valid batch", () => {
    const a = start();
    const ops: WireOp[] = [{ type: "replaceContent", id: "root", from: 0, to: 0, inlines: [{ type: "text", text: "ok" }] }];
    const applied = a.submit("bob", 0, 1, ops);
    expect(applied).toMatchObject({ t: "applied", seq: 1, origin: "bob" });
    expect(a.getVersion()).toBe(1);
  });

  it("honours caller limits", () => {
    const store = fromDoc(normalizeDoc({ version: 1, blocks: [{ id: "root", type: "paragraph", props: {}, content: [] }] }, registry), registry);
    const a = createAuthority({ registry, limits: { maxOps: 1 }, store });
    const two: WireOp[] = [{ type: "removeBlock", id: "x" }, { type: "removeBlock", id: "y" }];
    expect(a.submit("bob", 0, 1, two)).toBeNull();
  });
});
