import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { coreRegistry, fromDoc, normalizeDoc, toDoc } from "@jul-editor/core";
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
      ["DEFAULT_WIRE_LIMITS", "applyPinned", "settle", "applyWireOps", "createAuthority", "diffStores", "mapPoint", "mapSelectionOver", "resolveWireOp", "transformLists", "validateWireOps"].sort(),
    );
  });

  it("settles new, returning and unknown clients", () => {
    const clients = new Map<string, server.ClientBatches>();
    expect(server.settle(clients, "a", 0)).toEqual({ settled: 0, sequenced: 0 });
    expect(server.settle(clients, "a", 2)).toEqual({ settled: 2, sequenced: 0 });
    expect(server.settle(clients, "b", 4)).toEqual({ settled: 4 });
    expect(server.settle(clients, "b", 5)).toEqual({ settled: 5, sequenced: 0 });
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

  it("resends current snapshots for refused batches and ignores sequenced repeats after restart", () => {
    const a = createAuthority({ registry, limits: { maxOps: 1 } });
    const op: WireOp = { type: "removeBlock", id: "x" };
    const msg: CollabMessage = { t: "ops", from: "c", batch: 1, base: 0, ops: [op, op] };
    expect(a.handle(msg)).toMatchObject([{ t: "snapshot", version: 0 }]);
    a.submit("other", 0, 1, [op]);
    expect(a.handle(msg)).toMatchObject([{ t: "snapshot", to: "c", version: 1, settled: 1, sequenced: 0 }]);
    const ok = { ...msg, batch: 2, ops: [op] };
    expect(a.handle(ok)).toMatchObject([{ t: "applied", seq: 2 }]);
    expect(a.handle(ok)).toEqual([]);
    const restarted = createAuthority({ registry, ...a.snapshot(), sequenced: [["c", 2]] });
    expect(restarted.handle(ok)).toEqual([]);
    expect(restarted.handle({ ...msg, batch: 3, base: 99 })).toMatchObject([{ t: "snapshot", settled: 3, sequenced: 2 }]);
  });

  it("honours caller limits", () => {
    const store = fromDoc(normalizeDoc({ version: 1, blocks: [{ id: "root", type: "paragraph", props: {}, content: [] }] }, registry), registry);
    const a = createAuthority({ registry, limits: { maxOps: 1 }, store });
    const two: WireOp[] = [{ type: "removeBlock", id: "x" }, { type: "removeBlock", id: "y" }];
    expect(a.submit("bob", 0, 1, two)).toBeNull();
  });
});

describe("sequenced ops carry the ids the authority stored", () => {
  const doc = { version: 1, blocks: [{ id: "root", type: "paragraph", props: {}, content: [] }, { id: "t", type: "paragraph", props: {}, content: [] }] };
  const cell = (id: string) => ({ id, type: "tableCell", props: {}, content: [] });

  it.each<[string, WireOp]>([
    [
      "insertBlock of a table with a missing cell",
      { type: "insertBlock", parentId: null, after: "root", before: null, block: { id: "tab", type: "table", props: {}, children: [{ id: "r1", type: "tableRow", props: {}, children: [cell("c1"), cell("c2")] }, { id: "r2", type: "tableRow", props: {}, children: [cell("c3")] }] } },
    ],
    ["replaceBlock with a child id that is taken", { type: "replaceBlock", id: "t", block: { id: "t", type: "paragraph", props: {}, content: [], children: [{ id: "root", type: "paragraph", props: {}, content: [] }] } }],
  ])("%s replays to the same ids", (_name, op) => {
    const a = createAuthority({ registry: coreRegistry, doc });
    const pinned = server.applyPinned(a.getStore(), [op], coreRegistry);
    const stored = JSON.parse(JSON.stringify(pinned.ops));
    expect(toDoc(server.applyWireOps(a.getStore(), stored, coreRegistry).store)).toEqual(toDoc(pinned.store));
    const applied = a.submit("ai", 0, 1, [op])!;
    const replay = server.applyWireOps(fromDoc(normalizeDoc(doc, coreRegistry), coreRegistry), applied.ops, coreRegistry).store;
    expect(replay.records.size).toBeGreaterThan(2);
    expect(toDoc(replay)).toEqual(a.snapshot().doc);
  });

  it.each<[string, WireOp]>([
    ["insertBlock", { type: "insertBlock", parentId: null, after: null, before: null, block: { id: "x", type: "paragraph", props: {}, children: [{ id: "x", type: "paragraph", props: {} }] } }],
    ["replaceBlock", { type: "replaceBlock", id: "root", block: { id: "y", type: "paragraph", props: {}, children: [{ id: "root", type: "paragraph", props: {} }] } }],
  ])("refuses a %s payload that holds one id twice", (_name, op) => {
    expect(server.validateWireOps([op], { registry: coreRegistry })).toMatchObject({ ok: false, error: { code: "malformed" } });
  });

  it("sequences the repair of an emptied document before anyone gets a snapshot of it", () => {
    const a = createAuthority({ registry: coreRegistry, doc });
    a.submit("x", 0, 1, [{ type: "removeBlock", id: "root" }]);
    a.submit("y", 0, 1, [{ type: "removeBlock", id: "t" }]);
    const [repair, snap] = a.handle({ from: "z", t: "sync-request" }) as [CollabMessage, Extract<CollabMessage, { t: "snapshot" }>];
    expect(repair).toMatchObject({ t: "applied", seq: 3, ops: [{ type: "insertBlock" }] });
    expect(snap).toMatchObject({ t: "snapshot", to: "z", version: 3 });
    expect(snap.doc.blocks).toHaveLength(1);
    expect(normalizeDoc(snap.doc, coreRegistry)).toEqual(snap.doc); // the receiver has nothing left to invent
    expect(a.handle({ from: "z", t: "sync-request" })).toHaveLength(1);
  });
});
