import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHighlightController } from "./highlight.js";
import type { Highlighter } from "./highlight.js";

// Node environment with a stub root: the controller only reads root.ownerDocument and
// root.querySelector, and the CSS Custom Highlight API is stubbed on globalThis.

class FakeHighlight {
  add(): void {}
  delete(): boolean {
    return true;
  }
}

const registry = { blocks: new Map([["codeBlock", { content: "code", props: {} }]]) } as any;
const root = { ownerDocument: {}, querySelector: () => null } as any;
let records = new Map<string, any>();
const getState = () => ({ store: { records } }) as any;
const code = (id: string, text: string) => [id, { id, type: "codeBlock", props: { language: "ts" }, content: [{ type: "text", text }] }] as const;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("Highlight", FakeHighlight);
  vi.stubGlobal("CSS", { highlights: new Map() });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("highlight controller: full reset releases removed code blocks", () => {
  // Regression B1: onCommit(undefined) after the doc was replaced must release keys of blocks that
  // no longer exist, not only schedule the current ones.
  it("calls release() for a code block that a full reset removed", () => {
    const released: string[] = [];
    const highlighter: Highlighter = {
      highlight: () => [],
      release: (key) => {
        released.push(key);
      },
    };
    const ctrl = createHighlightController({ root, registry, getState, isComposing: () => false });
    ctrl.setHighlighter(highlighter);

    records = new Map([code("c1", "const a = 1")]);
    ctrl.onCommit(undefined);
    vi.advanceTimersByTime(60);

    records = new Map([code("c2", "let b = 2")]);
    ctrl.onCommit(undefined);
    vi.advanceTimersByTime(60);

    expect(released.some((key) => key.endsWith(":c1"))).toBe(true);
    ctrl.destroy();
  });
});

describe("highlight controller: synchronous highlighter errors", () => {
  // Regression B2: a highlight() that throws synchronously must behave like a rejected promise.
  // The throw happens inside a debounce timer, so it surfaces from advanceTimersByTime.
  it("does not let a synchronous throw from highlight() escape the timer", () => {
    const ctrl = createHighlightController({ root, registry, getState, isComposing: () => false });
    ctrl.setHighlighter({
      highlight() {
        throw new Error("boom");
      },
    });
    records = new Map([code("c3", "x")]);
    ctrl.onCommit(new Set(["c3"]));

    expect(() => vi.advanceTimersByTime(60)).not.toThrow();
    ctrl.destroy();
  });
});
