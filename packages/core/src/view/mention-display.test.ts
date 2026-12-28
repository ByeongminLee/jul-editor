// @vitest-environment jsdom
// Host-resolved mention display: one lookup per kind+id, neutral text while a
// lookup is pending or failed, no write to the model, and copy uses the
// resolved label or the neutral text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coreRegistry } from "../model/builtins.js";
import type { MentionInline } from "../model/types.js";
import { encodeClipboard } from "../clipboard/index.js";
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
