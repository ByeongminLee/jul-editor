import { createRoot } from "react-dom/client";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineBlock, defineMark, invalidateMentions, registerMentionResolver, type Block, type Doc } from "@jul-editor/core";
import { Editor, type ViewRendererProps } from "./";

afterEach(cleanup);

const doc = (blocks: Block[]): Doc => ({ version: 1, blocks });

describe("Editor.View", () => {
  it("passes a row height on to the stylesheet", () => {
    const cell = (id: string) => ({ id, type: "tableCell", props: {}, content: [{ type: "text", text: id }] });
    const { container } = render(<Editor.View doc={{ version: 1, blocks: [{ id: "t", type: "table", props: {}, children: [
      { id: "r1", type: "tableRow", props: { height: 175 }, children: [cell("a")] },
      { id: "r2", type: "tableRow", props: {}, children: [cell("b")] },
    ] }] }} />);
    const height = (id: string) => container.querySelector<HTMLElement>(`[data-id="${id}"]`)!.style.getPropertyValue("--jul-row-height");
    expect([height("r1"), height("r2")]).toEqual(["175px", ""]);
  });

  it("renders nested blocks, marks, ordered indexes and table span hooks without an editable root", () => {
    const saved = doc([
      { id: "p", type: "paragraph", props: {}, content: [{ type: "text", text: "strong", marks: [{ type: "bold" }] }] },
      { id: "o1", type: "orderedListItem", props: {}, content: [{ type: "text", text: "first" }], children: [
        { id: "nested", type: "paragraph", props: {}, content: [{ type: "text", text: "inner", marks: [{ type: "italic" }] }] },
      ] },
      { id: "o2", type: "orderedListItem", props: {}, content: [{ type: "text", text: "second" }] },
      { id: "table", type: "table", props: {}, children: [{ id: "row", type: "tableRow", props: {}, children: [
        { id: "cell", type: "tableCell", props: { colspan: 2, rowspan: 2 }, content: [{ type: "text", text: "value" }] },
      ] }] },
    ]);
    const { container } = render(<Editor.View doc={saved} className="editor-content" />);
    expect(container.querySelector(".editor-content [data-jul-editor-block][data-id='p'] strong")?.textContent).toBe("strong");
    expect(container.querySelector("[data-id='nested'] em")?.textContent).toBe("inner");
    expect(container.querySelector("[data-id='nested']")?.getAttribute("data-jul-editor-depth")).toBe("1");
    expect(container.querySelector("[data-id='o1']")?.getAttribute("data-jul-editor-index")).toBe("1");
    expect(container.querySelector("[data-id='o2']")?.getAttribute("data-jul-editor-index")).toBe("2");
    expect(container.querySelector("[data-id='cell']")?.getAttribute("data-jul-editor-colspan")).toBe("2");
    expect(container.querySelector("[data-id='cell']")?.getAttribute("data-jul-editor-rowspan")).toBe("2");
    expect(container.querySelector("[data-id='o1'] > [data-jul-editor-children] [data-id='nested']")).not.toBeNull();
    expect(container.querySelector("[contenteditable], input, textarea")).toBeNull();
  });

  it("passes read-only props to a custom renderer and reflects a new doc", () => {
    const card = defineBlock({ type: "customCard", content: "none", children: "none", props: { label: "" } });
    let seen: ViewRendererProps | undefined;
    function Card(props: ViewRendererProps) {
      seen = props;
      return <div data-testid="card">{String(props.block.props.label)}</div>;
    }
    const make = (label: string) => doc([{ id: "card", type: "customCard", props: { label } }]);
    const { container, rerender } = render(<Editor.View doc={make("A")} blocks={[card]} renderers={{ customCard: Card }} locale="ko" />);
    expect(container.querySelector("[data-testid='card']")?.textContent).toBe("A");
    expect(seen).toMatchObject({ readOnly: true, selected: false, locale: "ko" });
    seen!.updateProps({ label: "ignored" });
    expect(container.querySelector("[data-testid='card']")?.textContent).toBe("A");
    rerender(<Editor.View doc={make("B")} blocks={[card]} renderers={{ customCard: Card }} locale="ko" />);
    expect(container.querySelector("[data-testid='card']")?.textContent).toBe("B");
  });

  it("passes a custom container's inline content and nested blocks as children", () => {
    const callout = defineBlock({ type: "callout", content: "inline", children: "any", props: {} });
    function Callout({ children }: ViewRendererProps) { return <aside>{children}</aside>; }
    const saved = doc([{ id: "callout", type: "callout", props: {}, content: [{ type: "text", text: "note" }], children: [
      { id: "child", type: "paragraph", props: {}, content: [{ type: "text", text: "inside" }] },
    ] }]);
    const { container } = render(<Editor.View doc={saved} blocks={[callout]} renderers={{ callout: Callout }} />);
    expect(container.querySelector("[data-id='callout'] aside > [data-jul-editor-content]")?.textContent).toBe("note");
    expect(container.querySelector("[data-id='callout'] aside > [data-jul-editor-children] [data-id='child']")?.textContent).toBe("inside");
  });

  it("keeps underline, script, highlight and text-color marks in saved text", () => {
    const saved = doc([{ id: "marks", type: "paragraph", props: {}, content: [
      { type: "text", text: "under", marks: [{ type: "underline" }] },
      { type: "text", text: "sub", marks: [{ type: "subscript" }] },
      { type: "text", text: "sup", marks: [{ type: "superscript" }] },
      { type: "text", text: "lit", marks: [{ type: "highlight", attrs: { color: "yellow" } }] },
      { type: "text", text: "red", marks: [{ type: "textColor", attrs: { color: "red" } }] },
    ] }]);
    const { container } = render(<Editor.View doc={saved} />);
    const block = container.querySelector("[data-id='marks']")!;
    expect(block.querySelector("u")?.textContent).toBe("under");
    expect(block.querySelector("sub")?.textContent).toBe("sub");
    expect(block.querySelector("sup")?.textContent).toBe("sup");
    expect(block.querySelector("mark[data-jul-editor-highlight='yellow']")?.textContent).toBe("lit");
    expect(block.querySelector("span[data-jul-editor-color='red']")?.textContent).toBe("red");
  });

  it("uses heading and table semantics while retaining editor theme hooks", () => {
    const saved = doc([
      { id: "heading", type: "heading", props: { level: 2 }, content: [{ type: "text", text: "Report" }] },
      { id: "table", type: "table", props: { headerRow: true }, children: [
        { id: "header", type: "tableRow", props: {}, children: [
          { id: "head-cell", type: "tableCell", props: {}, content: [{ type: "text", text: "Name" }] },
        ] },
        { id: "body", type: "tableRow", props: {}, children: [
          { id: "body-cell", type: "tableCell", props: { colspan: 2 }, content: [{ type: "text", text: "Ada" }] },
        ] },
      ] },
    ]);
    const { container } = render(<Editor.View doc={saved} />);
    expect(container.querySelector("[data-id='heading'] h2[data-jul-editor-content]")?.textContent).toBe("Report");
    expect(container.querySelector("[data-id='table'] > table[data-jul-editor-children] thead tr[data-id='header'] th[data-id='head-cell']")?.textContent).toBe("Name");
    expect(container.querySelector("[data-id='table'] tbody tr[data-id='body'] td[data-id='body-cell'][colspan='2']")?.textContent).toBe("Ada");
    expect(container.querySelector("[data-id='body-cell']")?.getAttribute("data-jul-editor-colspan")).toBe("2");
    // the header row is marked for the sticky rules, and its cells are column headers
    expect(container.querySelector("[data-id='header'][data-jul-editor-header-row]")).not.toBeNull();
    expect(container.querySelector("[data-id='head-cell']")?.getAttribute("scope")).toBe("col");
  });

  it("sanitizes image, embed, attachment and marked-link URLs", () => {
    const saved = doc([
      { id: "bad-image", type: "image", props: { src: "javascript:alert(1)", alt: "bad" } },
      { id: "good-image", type: "image", props: { src: "https://images.example/a.png", alt: "good" } },
      { id: "bad-embed", type: "embed", props: { provider: "link", url: "javascript:alert(1)", title: "bad link" } },
      { id: "video", type: "embed", props: { provider: "youtube", id: "dQw4w9WgXcQ", title: "video" } },
      { id: "attachment", type: "attachment", props: { src: "data:text/html,evil", name: "report.pdf" } },
      { id: "link", type: "paragraph", props: {}, content: [{ type: "text", text: "unsafe", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] },
    ]);
    const { container } = render(<Editor.View doc={saved} />);
    expect(container.querySelector("[data-id='bad-image'] img")?.getAttribute("src")).toBeNull();
    expect(container.querySelector("[data-id='good-image'] img")?.getAttribute("src")).toBe("https://images.example/a.png");
    expect(container.querySelector("[data-id='bad-embed'] a")).toBeNull();
    expect(container.querySelector("[data-id='video'] iframe")?.getAttribute("src")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(container.querySelector("[data-id='video'] iframe")?.hasAttribute("sandbox")).toBe(true);
    expect(container.querySelector("[data-id='attachment'] a")).toBeNull();
    expect(container.querySelector("[data-id='link'] a")).toBeNull();
  });

  it("renders registered custom marks with their attributes, and font marks as styles", () => {
    const saved = doc([{ id: "p", type: "paragraph", props: {}, content: [
      { type: "text", text: "noted", marks: [{ type: "comment", attrs: { threadId: "t1" } }] },
      { type: "text", text: "big", marks: [{ type: "fontSize", attrs: { size: "18px" } }] },
    ] }]);
    const { container } = render(<Editor.View doc={saved} marks={[defineMark({ type: "comment", attrs: { threadId: "" } })]} />);
    expect(container.querySelector("[data-mark='comment'][data-mark-thread-id='t1']")?.textContent).toBe("noted");
    expect(container.querySelector<HTMLElement>("[data-mark='fontSize']")?.style.fontSize).toBe("18px");
  });

  it("resolves mention names per kind and never shows the stored name of a resolved kind", async () => {
    const mention = (id: string) => ({ type: "mention" as const, attrs: { kind: "page", id, label: `stored ${id}` } });
    const saved = doc([{ id: "p", type: "paragraph", props: {}, content: [mention("renamed"), mention("secret"), mention("gone"),
      { type: "mention", attrs: { kind: "plain", id: "x", label: "kept label" } }] }]);
    const renderChip = ({ id }: { id: string }) =>
      id === "renamed" ? { status: "ok" as const, label: "New name" } : id === "secret" ? { status: "noAccess" as const } : { status: "deleted" as const };
    const { container } = render(<Editor.View doc={saved} mentionKinds={[{ id: "page", renderChip }]} />);
    expect(container.textContent).not.toContain("stored");
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(Array.from(container.querySelectorAll("[data-mention]")).map((el) => [el.textContent, el.getAttribute("data-state")])).toEqual([
      ["New name", "ok"], ["No access", "noAccess"], ["Deleted", "deleted"], ["kept label", "stored"],
    ]);
    registerMentionResolver("page", undefined);
    invalidateMentions();
  });

  it("shows a mention answer that lands between the first render and the subscription", async () => {
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const before = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false; // act() would run effects at once and hide the gap
    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(<Editor.View
      doc={doc([{ id: "p", type: "paragraph", props: {}, content: [{ type: "mention", attrs: { kind: "late", id: "1", label: "stored" } }] }])}
      mentionKinds={[{ id: "late", renderChip: () => ({ status: "ok", label: "Resolved" }) }]}
    />);
    await new Promise((r) => setTimeout(r, 50));
    const text = host.textContent;
    root.unmount();
    env.IS_REACT_ACT_ENVIRONMENT = before;
    registerMentionResolver("late", undefined);
    expect(text).toBe("Resolved");
  });
});

it("copies resolved table cells as TSV and leaves partial text native", async () => {
  const saved = doc([{ id: "t", type: "table", props: {}, children: [
    { id: "r", type: "tableRow", props: {}, children: ["a", "b", "c"].map(id => ({
      id, type: "tableCell", props: {}, content: [{ type: "text", text: "ABCDE" }, { type: "mention", attrs: { kind: "copy", id, label: "April" } }],
    })) },
  ] }]);
  const view = render(<Editor.View doc={saved} mentionKinds={[{ id: "copy", renderChip: ({ id }) =>
    id === "a" ? { status: "ok", label: "May" } : { status: id === "b" ? "noAccess" : "deleted" } }]} />);
  await view.findByText("May");
  const table = view.getByRole("table");
  const text = view.getAllByText("ABCDE")[0]!.firstChild!;
  const data: Record<string, string> = {};
  const copy = () => fireEvent.copy(text.parentElement!, { clipboardData: { setData: (k: string, v: string) => { data[k] = v; } } });
  window.getSelection()!.setBaseAndExtent(text, 1, text, 3);
  expect(copy()).toBe(true);
  window.getSelection()!.selectAllChildren(text.parentElement!.closest("th")!);
  expect(copy()).toBe(false);
  expect(data["text/plain"]).toBe("ABCDE@May");
  window.getSelection()!.selectAllChildren(table);
  expect(copy()).toBe(false);
  expect(data["text/plain"]).toBe("ABCDE@May\tABCDE@No access\tABCDE@Deleted");
  expect(data["text/html"]).toContain("May");
  expect(data["text/html"]).not.toContain("April");
  registerMentionResolver("copy", undefined);
});

it("groups nested lists, restarts numbers and exposes checkbox state", () => {
  const item = (id: string, type = "orderedListItem", checked = false): Block => ({ id, type, props: { checked }, content: [{ type: "text", text: id }] });
  const saved = doc([{ ...item("one"), children: [item("nested", "bulletListItem")] }, item("two"),
    item("done", "todoListItem", true), item("pending", "todoListItem"), item("again")]);
  const view = render(<Editor.View doc={saved} />);
  expect(view.getAllByRole("list")).toHaveLength(4);
  expect(view.getAllByRole("listitem")).toHaveLength(6);
  expect(view.getAllByRole("checkbox").map(el => el.getAttribute("aria-checked"))).toEqual(["true", "false"]);
  expect(view.container.querySelector('[data-id="again"][data-jul-editor-index="1"]')).toBeTruthy();
  expect(view.container.querySelector('[data-jul-editor-view] > [data-id="one"] > [data-jul-editor-content]')).toBeTruthy();
});

it("localizes mention states per view and caches until invalidated", async () => {
  const saved = doc([{ id: "p", type: "paragraph", props: {}, content: [{ type: "mention", attrs: { kind: "cached", id: "1", label: "old" } }] }]);
  const resolve = vi.fn((deleted: boolean) => deleted ? { status: "deleted" as const } : { status: "noAccess" as const });
  const tree = (deleted: boolean) => {
    const kinds = [{ id: "cached", renderChip: () => resolve(deleted) }];
    return <><Editor.View doc={saved} mentionKinds={kinds} locale="ko" labels={{ mentionNoAccess: "비공개" }} />
      <Editor.View doc={saved} mentionKinds={kinds} /></>;
  };
  const view = render(tree(true));
  await view.findByLabelText("Deleted");
  view.getByLabelText("삭제됨");
  view.rerender(tree(false));
  await act(async () => {});
  expect(resolve).toHaveBeenCalledTimes(1);
  await act(async () => invalidateMentions("cached"));
  view.getByLabelText("비공개");
  view.getByLabelText("No access");
  expect(resolve).toHaveBeenCalledTimes(2);
  registerMentionResolver("cached", undefined);
});

it("highlights nested code per view and drops stale ranges", async () => {
  vi.useFakeTimers();
  const registry = new Map<string, Set<Range>>();
  const saved = (text: string) => doc([{ id: "p", type: "paragraph", props: {}, children: [
    { id: "c", type: "codeBlock", props: { language: "js" }, content: [{ type: "text", text }] },
  ] }]);
  const tokens = [{ token: "keyword" as const, from: 0, to: 1 }];
  let finish!: (value: typeof tokens) => void;
  const highlight = vi.fn((code: string) => code === "old" ? new Promise<typeof tokens>(r => { finish = r; }) : tokens);
  const tree = (text: string) => <Editor.View doc={saved(text)} highlighter={{ highlight }} />;
  try {
    vi.stubGlobal("Highlight", undefined);
    const view = render(tree("off"));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(highlight).not.toHaveBeenCalled();
    vi.stubGlobal("CSS", { highlights: registry });
    vi.stubGlobal("Highlight", Set);
    view.rerender(tree("old"));
    const other = render(tree("second"));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(highlight).toHaveBeenCalledWith("old", "js", expect.any(String));
    view.rerender(tree("new"));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); finish(tokens); });
    const ranges = registry.get("jul-editor-keyword")!;
    expect(Array.from(ranges, String).sort()).toEqual(["n", "s"]);
    other.unmount();
    expect(Array.from(ranges, String)).toEqual(["n"]);
    view.unmount();
    expect(ranges.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
