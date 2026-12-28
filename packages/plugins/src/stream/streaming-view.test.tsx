// @vitest-environment jsdom
import { fromMarkdown } from "@jul-editor/core/serde";
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STREAM_CSS, StreamingMarkdownView } from "./streaming-view.js";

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

async function* chunksOf(parts: string[]): AsyncGenerator<string> {
  for (const part of parts) yield part;
}

const paragraphs = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>('[data-type="paragraph"]'));

describe("StreamingMarkdownView: rendering", () => {
  it("numbers consecutive ordered items and restarts at a new list", () => {
    const { container } = render(<StreamingMarkdownView text={"1. One\n2. Two\n\nParagraph\n\n1. Three"} done />);
    const items = Array.from(container.querySelectorAll("[data-jul-editor-index]"));
    expect(items.map((item) => item.getAttribute("data-jul-editor-index"))).toEqual(["1", "2", "1"]);
  });

  it("renders the parsed stable and tail blocks", () => {
    const { container } = render(<StreamingMarkdownView text={"First para.\n\nSecond para"} />);
    const nodes = paragraphs(container);
    expect(nodes).toHaveLength(2);
    expect(nodes[0]!.textContent).toContain("First para.");
    expect(nodes[1]!.textContent).toContain("Second para");
  });

  it("keeps already rendered stable block nodes when the last paragraph grows", () => {
    const { container, rerender } = render(<StreamingMarkdownView text={"Stable one.\n\nTail"} />);
    const before = paragraphs(container)[0]!;

    rerender(<StreamingMarkdownView text={"Stable one.\n\nTail grows with more words"} />);
    const after = paragraphs(container);
    expect(after[0]).toBe(before);
    expect(after[1]!.textContent).toContain("Tail grows with more words");
  });

  it("keeps earlier stable nodes when a new stable block arrives", () => {
    const { container, rerender } = render(<StreamingMarkdownView text={"Alpha.\n\nBeta"} />);
    const alpha = paragraphs(container)[0]!;

    rerender(<StreamingMarkdownView text={"Alpha.\n\nBeta.\n\nGamma"} />);
    expect(paragraphs(container)[0]).toBe(alpha);
  });
});

describe("StreamingMarkdownView: server rendering", () => {
  const text = "- a\n  - b\n\n| h |\n|---|\n| c |\n\n> q\n>\n> - d\n\ntail";

  it.each([false, true])("hydrates nested blocks without a mismatch (done: %s)", async (done) => {
    const view = <StreamingMarkdownView text={text} done={done} />;
    const container = document.createElement("div");
    document.body.append(container);
    container.innerHTML = renderToString(view);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();
    render(view, { container, hydrate: true, onRecoverableError });
    expect(errors).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("keeps the rendered nodes when the text is done", () => {
    const { container, rerender } = render(<StreamingMarkdownView text={text} />);
    const before = Array.from(container.querySelectorAll("[data-id]"));
    rerender(<StreamingMarkdownView text={text} done />);
    expect(Array.from(container.querySelectorAll("[data-id]"))).toEqual(before);
    expect(container.querySelector("[data-id]")).toBe(before[0]);
  });
});

describe("StreamingMarkdownView: fade", () => {
  it("marks only newly added blocks with data-jul-editor-stream-new", () => {
    const { container, rerender } = render(<StreamingMarkdownView text={"Old.\n\n"} fade />);
    const old = paragraphs(container)[0]!;
    expect(old.closest("[data-jul-editor-stream-new]")).toBeNull();

    rerender(<StreamingMarkdownView text={"Old.\n\nFresh.\n\n"} fade />);
    const marked = container.querySelectorAll<HTMLElement>("[data-jul-editor-stream-new]");
    expect(marked.length).toBeGreaterThan(0);
    for (const node of Array.from(marked)) expect(node.textContent).toContain("Fresh.");
    expect(paragraphs(container)[0]!.closest("[data-jul-editor-stream-new]")).toBeNull();
  });

  it("marks nothing when fade is off", () => {
    const { container, rerender } = render(<StreamingMarkdownView text={"Old.\n\n"} />);
    rerender(<StreamingMarkdownView text={"Old.\n\nFresh.\n\n"} />);
    expect(container.querySelector("[data-jul-editor-stream-new]")).toBeNull();
  });
});

describe("StreamingMarkdownView: source", () => {
  const full = "Hello world.\n\nSecond part **bold**.";

  it("renders an async iterable of chunks and calls onDone with the final Doc", async () => {
    const onDone = vi.fn();
    const { container } = render(
      <StreamingMarkdownView source={chunksOf(["Hello ", "world.\n\n", "Second part **bo", "ld**."])} onDone={onDone} />,
    );
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(container.textContent).toContain("Hello world.");
    expect(container.textContent).toContain("Second part");
    expect(stripIds(onDone.mock.calls[0]![0])).toEqual(stripIds(fromMarkdown(full).doc));
  });

  it("reports a failed read and releases the source without waiting for unmount", async () => {
    const error = new Error("disconnected");
    const onError = vi.fn();
    const stream = new ReadableStream<string>({ start(controller) { controller.error(error); } });
    render(<StreamingMarkdownView source={stream} onError={onError} />);
    await waitFor(() => expect(onError).toHaveBeenCalledWith(error));
    expect(stream.locked).toBe(false);
  });

  it("accepts a ReadableStream of chunks", async () => {
    const onDone = vi.fn();
    const stream = new ReadableStream<string>({
      start(controller) {
        controller.enqueue("Hello ");
        controller.enqueue("world.\n\nSecond part **bold**.");
        controller.close();
      },
    });
    render(<StrictMode><StreamingMarkdownView source={stream} onDone={onDone} /></StrictMode>);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(stripIds(onDone.mock.calls[0]![0])).toEqual(stripIds(fromMarkdown(full).doc));
    expect(stream.locked).toBe(false);
  });
});

describe("STREAM_CSS", () => {
  it("has a 160ms opacity fade guarded by reduced motion and targets the new-block marker", () => {
    expect(typeof STREAM_CSS).toBe("string");
    expect(STREAM_CSS).toContain("data-jul-editor-stream-new");
    expect(STREAM_CSS).toContain("160ms");
    expect(STREAM_CSS).toContain("opacity");
    expect(STREAM_CSS).toContain("prefers-reduced-motion");
  });
});
