// @vitest-environment jsdom
import { fromMarkdown } from "@jul-editor/core/serde";
import type { Block } from "@jul-editor/core";
import { cleanup, render, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { splitStable } from "./block-splitter.js";
import { StreamingDoc } from "./streaming-doc.js";
import { StreamingMarkdownView } from "./streaming-view.js";
import type { StreamingMarkdownViewProps } from "./streaming-view.js";

afterEach(cleanup);

function stripIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripIds);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "id")
        .map(([key, item]) => [key, stripIds(item)]),
    );
  }
  return value;
}

const textsOf = (blocks: Block[]): string[] => blocks.map((b) => (b.content ?? []).map((c) => (c as { text?: string }).text ?? "").join(""));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Regression A1: an HTML block whose blank line arrives in an earlier append lost its text.
// Each case is [first append, second append, lead text of the stable block, full HTML block text].
const HTML_BLOCK_CASES: Array<[string, string, string | null, string]> = [
  ["a\n\n<pre>\nline\n\n", "line2\n</pre>\n", "a", "<pre>\nline\n\nline2\n</pre>"],
  ["<pre>\nline\n\n", "line2\n</pre>\n", null, "<pre>\nline\n\nline2\n</pre>"],
  ["para\n\n<!--\nc\n\n", "m\n-->\n", "para", "<!--\nc\n\nm\n-->"],
  ["x\n\n<script>\nvar a;\n\n", "var b;\n</script>\n", "x", "<script>\nvar a;\n\nvar b;\n</script>"],
];

describe("StreamingDoc: HTML blocks split by a blank line", () => {
  it.each(HTML_BLOCK_CASES)("keeps the whole HTML block after the second append (%j)", (first, second, lead, block) => {
    const stream = new StreamingDoc();
    stream.append(first);
    const snapshot = stream.append(second);
    const texts = textsOf(snapshot.blocks);
    expect(texts.join("\n")).toContain(block);
    if (lead !== null) expect(texts[0]).toBe(lead);
  });
});

// Regression A1 (trailing newline): the last snapshot must equal finish() once the text is complete.
describe("StreamingDoc: last snapshot equals finish()", () => {
  it("matches finish() for an indented-code tab line with a trailing newline", () => {
    const stream = new StreamingDoc();
    const snapshot = stream.append("\tTab code\n");
    expect(stripIds(snapshot.blocks)).toEqual(stripIds(stream.finish().blocks));
  });
});

// Regression A1: splitStable must not treat a blank line inside a raw HTML block as a boundary.
// The inputs end inside the block: a later blank line would move the boundary past the block,
// which hides the bug, so only an open block exposes it.
describe("splitStable: raw HTML blocks", () => {
  it("does not split inside an open <pre>", () => {
    expect(splitStable("<pre>\nline\n\nline2\n")).toEqual({ stable: "", tail: "<pre>\nline\n\nline2\n" });
  });

  it("does not split inside an open <script>", () => {
    expect(splitStable("<script>\nvar a;\n\nvar b;\n")).toEqual({ stable: "", tail: "<script>\nvar a;\n\nvar b;\n" });
  });

  it("does not split inside an open HTML comment", () => {
    expect(splitStable("<!--\nc\n\nm\n")).toEqual({ stable: "", tail: "<!--\nc\n\nm\n" });
  });

  it("still splits after a <div> block at its blank line", () => {
    const split = splitStable("<div>\nmiddle\n\nafter");
    expect(split.stable).toBe("<div>\nmiddle\n\n");
    expect(split.tail).toBe("after");
  });
});

// Regression A2: after the stream completes, the view must show finish()'s blocks, not the
// repaired tail that was shown mid-stream.
describe("StreamingMarkdownView: completed output", () => {
  it("text mode with done shows no bold mark for an unclosed ** and matches finish()", () => {
    const props = { text: "Price is **10", done: true } as StreamingMarkdownViewProps;
    const { container } = render(createElement(StreamingMarkdownView, props));
    expect(container.querySelector("strong, b")).toBeNull();
    expect(container.textContent).toContain("Price is **10");
  });

  it("source mode shows finish() once the stream has ended", async () => {
    async function* chunks(): AsyncGenerator<string> {
      yield "Price is ";
      yield "**10";
    }
    const onDone = vi.fn();
    const { container } = render(createElement(StreamingMarkdownView, { source: chunks(), onDone }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(container.querySelector("strong, b")).toBeNull();
    });
    expect(container.textContent).toBe("Price is **10");
  });
});

// Regression A3: unmounting must stop consuming the source instead of leaving it open.
describe("StreamingMarkdownView: unmount releases the source", () => {
  it("cancels an idle ReadableStream and releases its lock", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<string>({
      start(controller) {
        controller.enqueue("Hello world\n\n");
      },
      cancel,
    });
    const { container, unmount } = render(createElement(StreamingMarkdownView, { source: stream }));
    await waitFor(() => expect(container.textContent).toContain("Hello world"));
    unmount();
    await sleep(30);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(stream.locked).toBe(false);
  });

  // Limitation: a generator whose next() is pending cannot be closed by return() until that
  // next() settles, so a generator's finally cannot be observed while the source is idle. This
  // test uses a hand-written async iterator whose return() runs immediately. See NEEDS-REVIEW.
  it("calls return() on an idle async source when unmounted", async () => {
    const returned = vi.fn(() => Promise.resolve({ done: true as const, value: undefined }));
    let pulls = 0;
    const iterator: AsyncIterator<string> = {
      next: () => {
        pulls++;
        if (pulls === 1) return Promise.resolve({ done: false, value: "Hello world\n\n" });
        return new Promise<IteratorResult<string>>(() => {});
      },
      return: returned,
    };
    const source: AsyncIterable<string> = { [Symbol.asyncIterator]: () => iterator };
    const { container, unmount } = render(createElement(StreamingMarkdownView, { source }));
    await waitFor(() => expect(container.textContent).toContain("Hello world"));
    unmount();
    await sleep(30);
    expect(returned).toHaveBeenCalledTimes(1);
  });
});
