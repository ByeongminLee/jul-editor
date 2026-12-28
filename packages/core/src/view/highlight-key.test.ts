// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { coreRegistry } from "../model/builtins.js";
import { fromDoc } from "../store/store.js";
import { doc } from "../store/test-helpers.js";
import { renderAll } from "./render.js";
import type { ViewRenderCtx } from "./render.js";
import { createHighlightController } from "./highlight.js";
import type { Highlighter } from "./highlight.js";

// Contract under test (f3-design "Core change"): Highlighter.highlight receives a
// third argument `key` that is stable for one code block across re-highlights and
// different between code blocks; Highlighter.release(key) is called for a key when
// its code block is removed, when the controller is destroyed, and for the previous
// highlighter's keys on setHighlighter(other).

function ctx(): ViewRenderCtx {
  return { registry: coreRegistry, blockEls: new Map(), isComposing: () => false };
}

function codeDoc(ids: string[]) {
  const all: Record<string, { id: string; type: string; props: { language: string }; content: { type: "text"; text: string }[] }> = {
    c1: { id: "c1", type: "codeBlock", props: { language: "ts" }, content: [{ type: "text", text: "const x = 1;" }] },
    c2: { id: "c2", type: "codeBlock", props: { language: "js" }, content: [{ type: "text", text: "let y = 2;" }] },
  };
  return doc(ids.map((id) => all[id]!));
}

const DEBOUNCE_WAIT_MS = 80;
const wait = () => new Promise((r) => setTimeout(r, DEBOUNCE_WAIT_MS));

// Minimal spec-shaped Highlight / CSS.highlights stand-ins (jsdom has neither).
class FakeHighlight {
  ranges = new Set<Range>();
  add(r: Range): void {
    this.ranges.add(r);
  }
  delete(r: Range): boolean {
    return this.ranges.delete(r);
  }
}

function installFakeHighlightApi(): void {
  const named = new Map<string, FakeHighlight>();
  (globalThis as unknown as { Highlight: unknown }).Highlight = FakeHighlight;
  (globalThis as unknown as { CSS: unknown }).CSS = {
    highlights: {
      set: (name: string, h: FakeHighlight) => named.set(name, h),
      get: (name: string) => named.get(name),
      delete: (name: string) => named.delete(name),
    },
  };
}

function uninstallHighlightApi(): void {
  delete (globalThis as unknown as { Highlight?: unknown }).Highlight;
  delete (globalThis as unknown as { CSS?: unknown }).CSS;
}

interface Recorder {
  highlighter: Highlighter;
  /** key received by highlight(), per call, keyed by the code text it was given */
  keysByCode: Map<string, Set<string | undefined>>;
  releasedKeys: string[];
}

function recordingHighlighter(): Recorder {
  const keysByCode = new Map<string, Set<string | undefined>>();
  const releasedKeys: string[] = [];
  const highlighter: Highlighter = {
    highlight(code: string, _language: string, key?: string) {
      const set = keysByCode.get(code) ?? new Set<string | undefined>();
      set.add(key);
      keysByCode.set(code, set);
      return [];
    },
    release(key: string) {
      releasedKeys.push(key);
    },
  };
  return { highlighter, keysByCode, releasedKeys };
}

function keysOf(rec: Recorder, code: string): (string | undefined)[] {
  return [...(rec.keysByCode.get(code) ?? [])];
}

const C1 = "const x = 1;";
const C2 = "let y = 2;";

describe("createHighlightController: per-block key and release contract", () => {
  let root: HTMLElement;
  let state: { store: ReturnType<typeof fromDoc> };

  beforeEach(() => {
    installFakeHighlightApi();
    root = document.createElement("div");
    state = { store: fromDoc(codeDoc(["c1", "c2"]), coreRegistry) };
    renderAll(root, state.store, ctx());
  });

  afterEach(() => {
    uninstallHighlightApi();
  });

  function makeController(highlighter: Highlighter) {
    const controller = createHighlightController({
      root,
      registry: coreRegistry,
      getState: () => ({ store: state.store, selection: null }),
      isComposing: () => false,
    });
    controller.setHighlighter(highlighter);
    return controller;
  }

  it("passes a string key as the third argument to highlight()", async () => {
    const rec = recordingHighlighter();
    const controller = makeController(rec.highlighter);
    await wait();
    const k1 = keysOf(rec, C1);
    const k2 = keysOf(rec, C2);
    expect(k1.length).toBe(1);
    expect(k2.length).toBe(1);
    expect(typeof k1[0]).toBe("string");
    expect(typeof k2[0]).toBe("string");
    controller.destroy();
  });

  it("uses the same key for the same code block across re-highlights", async () => {
    const rec = recordingHighlighter();
    const controller = makeController(rec.highlighter);
    await wait();
    controller.onCommit(new Set(["c1"]));
    await wait();
    controller.onCommit(new Set(["c1"]));
    await wait();
    const k1 = keysOf(rec, C1);
    expect(rec.keysByCode.get(C1)!.size).toBe(1);
    expect(k1[0]).toEqual(expect.any(String));
    controller.destroy();
  });

  it("uses different keys for two different code blocks", async () => {
    const rec = recordingHighlighter();
    const controller = makeController(rec.highlighter);
    await wait();
    const k1 = keysOf(rec, C1)[0];
    const k2 = keysOf(rec, C2)[0];
    expect(k1).toBeDefined();
    expect(k2).toBeDefined();
    expect(k1).not.toBe(k2);
    controller.destroy();
  });

  it("calls release(key) with the removed block's key when that block leaves the store", async () => {
    const rec = recordingHighlighter();
    const controller = makeController(rec.highlighter);
    await wait();
    const c2Key = keysOf(rec, C2)[0];
    const c1Key = keysOf(rec, C1)[0];
    expect(c2Key).toBeDefined();

    // c2 removed from the document, then the commit reports it as changed
    state.store = fromDoc(codeDoc(["c1"]), coreRegistry);
    controller.onCommit(new Set(["c2"]));

    expect(rec.releasedKeys).toContain(c2Key);
    expect(rec.releasedKeys).not.toContain(c1Key);
    controller.destroy();
  });

  it("calls release(key) for every key it highlighted when the controller is destroyed", async () => {
    const rec = recordingHighlighter();
    const controller = makeController(rec.highlighter);
    await wait();
    const allKeys = [...new Set([...keysOf(rec, C1), ...keysOf(rec, C2)])] as string[];
    expect(allKeys.length).toBe(2);
    controller.destroy();
    for (const k of allKeys) expect(rec.releasedKeys).toContain(k);
  });

  it("calls release(key) on the previous highlighter for its keys when setHighlighter(other) is called", async () => {
    const first = recordingHighlighter();
    const second = recordingHighlighter();
    const controller = makeController(first.highlighter);
    await wait();
    const firstKeys = [...new Set([...keysOf(first, C1), ...keysOf(first, C2)])] as string[];
    expect(firstKeys.length).toBe(2);

    controller.setHighlighter(second.highlighter);
    await wait();

    for (const k of firstKeys) expect(first.releasedKeys).toContain(k);
    expect(second.releasedKeys).toEqual([]);
    controller.destroy();
  });
});
