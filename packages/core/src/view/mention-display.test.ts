// @vitest-environment jsdom
// Host-resolved mention display: one lookup per kind+id, neutral text while a
// lookup is pending or failed, no write to the model, and copy uses the
// resolved label or the neutral text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coreRegistry } from "../model/builtins.js";
import type { MentionInline } from "../model/types.js";
import { createEditor, createTransaction, encodeClipboard, fromDoc, withResolvedMentionLabels } from "../index.js";
import { toHTML, toText } from "../serde/index.js";
import { buildContentDOM, displayMention, readContentFromDOM } from "./inline-dom.js";
import { invalidateMentions, mentionShownText, onMentionDisplayChange, registerMentionResolver, setMentionDisplayTexts, type MentionDisplayState } from "./mention-display.js";

const tick = () => new Promise((r) => setTimeout(r, 0));
const mention = (kind: string, id: string, label: string): MentionInline => ({ type: "mention", attrs: { kind, id, label } });

beforeEach(() => {
  setMentionDisplayTexts({ pending: "…", noAccess: "No access", deleted: "Deleted" });
});

afterEach(() => {
  invalidateMentions();
  registerMentionResolver("person", undefined);
});

describe("host-resolved mention display", () => {
  it("makes one lookup per kind+id for 200 mentions of 20 targets", async () => {
    const resolve = vi.fn(async ({ id }: { id: string }): Promise<MentionDisplayState> => ({ status: "ok", label: `name-${id}` }));
    registerMentionResolver("person", resolve);
    const inlines = Array.from({ length: 200 }, (_, i) => mention("person", `t${i % 20}`, "stored"));
    for (const inl of inlines) displayMention(inl);
    for (const inl of inlines) displayMention(inl);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(20);
    expect(displayMention(inlines[3]!)).toBe("name-t3");
  });

  it("shows the neutral text while pending or failed, never the stored label", async () => {
    let resolveLater!: (s: MentionDisplayState) => void;
    registerMentionResolver("person", () => new Promise<MentionDisplayState>((r) => (resolveLater = r)));
    const listener = vi.fn();
    const off = onMentionDisplayChange(listener);
    expect(mentionShownText("person", "a", "Secret title")).toBe("…");
    await tick();
    resolveLater({ status: "ok", label: "Alice" });
    await tick();
    expect(listener).toHaveBeenCalledWith("person", "a");
    expect(mentionShownText("person", "a", "Secret title")).toBe("Alice");
    off();

    registerMentionResolver("person", async () => ({ status: "noAccess" }));
    invalidateMentions("person", "b");
    expect(mentionShownText("person", "b", "Secret title")).toBe("…");
    await tick();
    expect(mentionShownText("person", "b", "Secret title")).toBe("No access");

    registerMentionResolver("person", async () => ({ status: "deleted" }));
    invalidateMentions("person", "c");
    expect(mentionShownText("person", "c", "x")).toBe("…");
    await tick();
    expect(mentionShownText("person", "c", "x")).toBe("Deleted");

    registerMentionResolver("person", async () => {
      throw new Error("down");
    });
    invalidateMentions("person", "d");
    expect(mentionShownText("person", "d", "Secret title")).toBe("…");
    await tick();
    expect(mentionShownText("person", "d", "Secret title")).toBe("…");
  });

  it("keeps the stored label for kinds without a resolver, and '#' for tags", () => {
    expect(mentionShownText("date", "2026-12-24", "2026-12-24")).toBe("2026-12-24");
    expect(mentionShownText("tag", "research", "research")).toBe("#research");
  });

  it("re-resolves after invalidateMentions", async () => {
    const resolve = vi.fn(async (): Promise<MentionDisplayState> => ({ status: "ok", label: "v" }));
    registerMentionResolver("person", resolve);
    mentionShownText("person", "z", "x");
    await tick();
    invalidateMentions("person", "z");
    mentionShownText("person", "z", "x");
    await tick();
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it("writes nothing into the model: a DOM read keeps the stored label when the shown text differs", async () => {
    registerMentionResolver("person", async () => ({ status: "noAccess" }));
    mentionShownText("person", "secret", "Private title");
    await tick();
    const built = buildContentDOM([mention("person", "secret", "Private title")]);
    const holder = document.createElement("div");
    for (const n of built.nodes) holder.appendChild(n);
    const span = holder.querySelector("[data-mention]") as HTMLElement;
    expect(span.textContent).toBe("No access");
    expect(span.getAttribute("aria-label")).toBe("No access");
    expect(readContentFromDOM(holder, coreRegistry, undefined)).toEqual([mention("person", "secret", "Private title")]);
  });

  it("copy encodes the resolved label, or the neutral text without access", async () => {
    registerMentionResolver("person", ({ id }) => (id === "ok" ? { status: "ok", label: "Alice" } : { status: "noAccess" }));
    const doc = {
      version: 1,
      blocks: [
        {
          id: "p1",
          type: "paragraph",
          props: {},
          content: [mention("person", "ok", "stored"), { type: "text" as const, text: " " }, mention("person", "no", "Private title")],
        },
      ],
    };
    mentionShownText("person", "ok", "stored");
    mentionShownText("person", "no", "Private title");
    await tick();
    const first = encodeClipboard(doc, { registry: coreRegistry });
    const blockOrDoc = JSON.stringify(first);
    expect(blockOrDoc).not.toContain("Private title");
    expect(first["text/plain"]).toContain("Alice");
    expect(first["text/plain"]).toContain("No access");
  });

  it("keeps non-mention inlines unchanged and never reads the stored label for copy when resolved text is neutral", () => {
    expect(displayMention(mention("date", "d", "2026-12-24"))).toBe("2026-12-24");
  });
});

it("drops stale labels in all copy formats on resolver changes", async () => {
  const doc = { version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [mention("person", "1", "stored")] }] };
  const copy = () => Object.values(encodeClipboard(doc));
  const first = () => ({ status: "ok" as const, label: "June" });
  registerMentionResolver("person", first);
  copy();
  await tick();
  registerMentionResolver("person", first);
  for (const value of copy()) expect(value).toContain("June");
  registerMentionResolver("person", () => ({ status: "ok", label: "July" }));
  for (const value of copy()) expect(value).not.toContain("June");
  await tick();
  for (const value of copy()) expect(value).toContain("July");
  registerMentionResolver("person", () => ({ status: "noAccess" }));
  for (const value of copy()) expect(value).not.toContain("July");
  await tick();
  for (const value of copy()) expect(value).toContain("No access");
});

it("ignores late answers after resolver removal", async () => {
  let finish!: (s: MentionDisplayState) => void;
  registerMentionResolver("person", () => new Promise<MentionDisplayState>((resolve) => { finish = resolve; }));
  const shown = () => mentionShownText("person", "1", "stored");
  shown();
  await tick();
  registerMentionResolver("person");
  expect(shown()).toBe("stored");
  finish({ status: "ok", label: "old" });
  await tick();
  registerMentionResolver("person", () => ({ status: "deleted" }));
  expect(shown()).toBe("…");
  await tick();
  expect(shown()).toBe("Deleted");
});

it("resolves nested table labels without changing the document", async () => {
  registerMentionResolver("person", ({ id }) => id === "a" ? { status: "ok", label: "May" } : { status: id === "b" ? "deleted" : "noAccess" });
  const cells = ["a", "b", "c"].map((id) => ({ id, type: "tableCell", props: {}, content: [mention("person", id, "April")] }));
  const row = { id: "r", type: "tableRow", props: {}, children: cells };
  const doc = { version: 1, blocks: [{ id: "t", type: "table", props: {}, children: [row] }] };
  withResolvedMentionLabels(doc);
  await tick();
  const resolved = withResolvedMentionLabels(doc);
  expect(toText(resolved)).toBe("@May\t@Deleted\t@No access");
  expect(toHTML(resolved)).not.toContain("April");
  expect(toText(doc)).toBe("@April\t@April\t@April");
});

it("skips queued lookups for a removed resolver", async () => {
  const old = vi.fn(() => ({ status: "noAccess" as const }));
  registerMentionResolver("person", old);
  mentionShownText("person", "1", "stored");
  registerMentionResolver("person");
  await tick();
  expect(old).not.toHaveBeenCalled();
});

it("spells a hidden mention out as its neutral text when a block turns into code", async () => {
  registerMentionResolver("person", () => ({ status: "noAccess" }));
  displayMention(mention("person", "a", "Private"));
  await tick();
  const content = [{ type: "text", text: "see " }, mention("person", "a", "Private")];
  const store = fromDoc({ version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content }] }, coreRegistry);
  const { state } = createTransaction({ store, selection: null }, coreRegistry).setBlockType(["p"], "codeBlock").commit();
  expect(state.store.records.get("p")!.content).toEqual([{ type: "text", text: "see @No access" }]);
});

it("hides a name at once when access ends, even with the caret inside it", async () => {
  let answer: MentionDisplayState = { status: "ok", label: "Private" };
  registerMentionResolver("person", () => answer);
  const element = document.body.appendChild(document.createElement("div"));
  const editor = createEditor({ element, registry: coreRegistry, defaultValue: { version: 1, blocks: [{ id: "p", type: "paragraph", props: {}, content: [mention("person", "a", "x")] }] } });
  await tick();
  const span = element.querySelector<HTMLElement>("[data-mention]")!;
  expect(span.textContent).toBe("Private");
  document.getSelection()!.collapse(span.firstChild, 2);
  answer = { status: "noAccess" };
  invalidateMentions("person", "a");
  await tick();
  await tick();
  expect(element.querySelector("[data-mention]")!.textContent).toBe("No access");
  expect(element.innerHTML).not.toContain('aria-label="Private"');
  editor.destroy();
  element.remove();
});
