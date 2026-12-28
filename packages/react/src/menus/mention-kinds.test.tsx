// MentionMenu with host-defined kinds (`kinds`): six kinds in one menu,
// grouped results, Tab filter, keyboard + IME guard, stale-response drop,
// loading/empty/error states, MentionChip (renderChip), and round trips.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coreRegistry } from "@jul-editor/core";
import type { Doc } from "@jul-editor/core";
import { fromHTML, fromMarkdown, toHTML, toMarkdown } from "@jul-editor/core/serde";
import type { EditorContextValue } from "../context.js";
import { EditorContext, LabelsContext } from "../context.js";
import { EN_LABELS, KO_LABELS } from "../labels.js";
import { MentionMenu } from "./mention-menu.js";
import { MentionChip } from "./mention-chip.js";
import type { MentionKindSpec, MentionSearchResult } from "./types.js";

interface FakeConfig {
  char: string;
  onUpdate(state: { open: boolean; query: string; range: { blockId: string; from: number; to: number } | null; rect: null }): void;
  onKey?(e: { key: string; isComposing?: boolean; keyCode?: number }): boolean;
}

let captured: FakeConfig | null = null;
const tx = { replaceContent: vi.fn(), setSelection: vi.fn() };
tx.replaceContent.mockImplementation(() => tx);
tx.setSelection.mockImplementation(() => tx);
const update = vi.fn((fn: (t: typeof tx) => void) => fn(tx));
const registerSuggestion = vi.fn((config: FakeConfig) => {
  captured = config;
  return { closeSuggestion: vi.fn(), replaceRange: vi.fn(), destroy: vi.fn() };
});

vi.mock("../hooks.js", () => ({
  useEditor: () => ({ registerSuggestion, update, getState: () => ({ store: { records: new Map() } }) }),
}));

const FAKE_CTX = {} as unknown as EditorContextValue;

function openWith(query = "", range = { blockId: "b1", from: 0, to: 1 }) {
  captured!.onUpdate({ open: true, query, range, rect: null });
}

function press(key: string) {
  return captured!.onKey!({ key });
}

const SIX_RESULTS: Record<string, { id: string; label: string }> = {
  person: { id: "u1", label: "Alice" },
  page: { id: "p1", label: "Roadmap" },
  issue: { id: "JUL-12", label: "Fix menu focus" },
  file: { id: "f1", label: "spec.pdf" },
  event: { id: "e1", label: "Launch review" },
  date: { id: "2026-12-24", label: "2026-12-24" },
};

function sixKinds(): MentionKindSpec[] {
  return [
    ["person", "Person"],
    ["page", "Page"],
    ["issue", "Issue"],
    ["file", "File"],
    ["event", "Event"],
    ["date", "Date"],
  ].map(([id, label]) => ({
    id: id!,
    label: label!,
    search: vi.fn(async () => [SIX_RESULTS[id!]!]),
  }));
}

function renderMenu(kinds: MentionKindSpec[], labels = EN_LABELS) {
  return render(
    <EditorContext.Provider value={FAKE_CTX}>
      <LabelsContext.Provider value={labels}>
        <MentionMenu kinds={kinds} />
      </LabelsContext.Provider>
    </EditorContext.Provider>,
  );
}

beforeEach(() => {
  registerSuggestion.mockClear();
  update.mockClear();
  tx.replaceContent.mockClear();
  captured = null;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("MentionMenu with six host kinds", () => {
  it("groups results by kind, moves with arrows, inserts the highlighted kind on Enter, and round-trips all six", async () => {
    vi.useFakeTimers();
    const kinds = sixKinds();
    renderMenu(kinds);
    act(() => openWith());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    for (const k of kinds) expect(screen.getByRole("group", { name: k.label })).toBeDefined();
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Alice", "Roadmap", "Fix menu focus", "spec.pdf", "Launch review", "2026-12-24"]);

    act(() => {
      press("ArrowDown");
      press("ArrowDown");
    });
    expect(screen.getAllByRole("option")[2]!.getAttribute("aria-selected")).toBe("true");

    act(() => {
      press("Enter");
    });
    const inserted = tx.replaceContent.mock.calls[0]![3] as Array<{ type: string; attrs?: unknown }>;
    expect(inserted[0]).toEqual({ type: "mention", attrs: { kind: "issue", id: "JUL-12", label: "Fix menu focus" } });

    // All six kinds survive Markdown, HTML and JSON.
    const doc: Doc = {
      version: 1,
      blocks: [
        {
          id: "p1",
          type: "paragraph",
          props: {},
          content: kinds.map((k) => ({ type: "mention" as const, attrs: { kind: k.id, id: SIX_RESULTS[k.id]!.id, label: SIX_RESULTS[k.id]!.label } })),
        },
      ],
    };
    const { markdown } = toMarkdown(doc, { registry: coreRegistry });
    const content = doc.blocks[0]!.content;
    expect(fromMarkdown(markdown, { registry: coreRegistry }).doc.blocks[0]!.content).toEqual(content);
    expect(fromHTML(toHTML(doc, { registry: coreRegistry }), { registry: coreRegistry }).doc.blocks[0]!.content).toEqual(content);
    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
  });

  it("Tab cycles the kind filter and only that kind's results are searched and shown", async () => {
    vi.useFakeTimers();
    const kinds = sixKinds();
    renderMenu(kinds);
    act(() => openWith());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    const pageCalls = vi.mocked(kinds[1]!.search).mock.calls.length;
    act(() => {
      press("Tab"); // All -> Person
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Alice"]);
    expect(vi.mocked(kinds[1]!.search).mock.calls.length).toBe(pageCalls);
  });

  it("drops a late response for an older query and aborts its request", async () => {
    vi.useFakeTimers();
    let resolveOld!: (v: MentionSearchResult[]) => void;
    const signals: AbortSignal[] = [];
    const kinds: MentionKindSpec[] = [
      {
        id: "person",
        label: "Person",
        search: vi.fn((q: string, signal: AbortSignal) => {
          signals.push(signal);
          if (q === "a") return new Promise<MentionSearchResult[]>((r) => (resolveOld = r));
          return Promise.resolve([{ id: "b", label: "bob" }]);
        }),
      },
    ];
    renderMenu(kinds);
    act(() => openWith("a"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    act(() => openWith("ab"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(signals[0]!.aborted).toBe(true);
    await act(async () => {
      resolveOld([{ id: "a", label: "stale" }]);
    });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["bob"]);
  });

  it("ignores Enter while an IME composition is active", async () => {
    vi.useFakeTimers();
    renderMenu(sixKinds());
    act(() => openWith());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    let handled = true;
    act(() => {
      handled = captured!.onKey!({ key: "Enter", isComposing: true, keyCode: 229 });
    });
    expect(handled).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("shows loading, empty and error states with localized text", async () => {
    vi.useFakeTimers();
    const kinds: MentionKindSpec[] = [
      { id: "person", label: "Person", search: vi.fn(() => new Promise<never>(() => {})) },
    ];
    const { unmount } = renderMenu(kinds, KO_LABELS);
    act(() => openWith());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.getByText("불러오는 중...")).toBeDefined();
    unmount();

    renderMenu([{ id: "person", label: "Person", search: vi.fn(async () => []) }]);
    act(() => openWith());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.getByText("No results")).toBeDefined();
    cleanup();

    renderMenu([{ id: "person", label: "Person", search: vi.fn(async () => { throw new Error("down"); }) }]);
    act(() => openWith());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(screen.getByText("Search failed")).toBeDefined();
  });
});

describe("MentionChip", () => {
  const kind = (renderChip: MentionKindSpec["renderChip"]): MentionKindSpec => ({ id: "page", label: "Page", search: async () => [], renderChip });

  it("shows the host's current label, or 'No access' / 'Deleted' without ever showing a stored title", async () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <LabelsContext.Provider value={EN_LABELS}>
        <MentionChip kinds={[kind(async () => ({ status: "ok", label: "Renamed" }))]} kind="page" id="p1" label="Old" />
      </LabelsContext.Provider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("Renamed")).toBeDefined();

    rerender(
      <LabelsContext.Provider value={EN_LABELS}>
        <MentionChip kinds={[kind(() => ({ status: "noAccess" }))]} kind="page" id="p2" label="Secret title" />
      </LabelsContext.Provider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("No access")).toBeDefined();
    expect(screen.queryByText("Secret title")).toBeNull();

    rerender(
      <LabelsContext.Provider value={EN_LABELS}>
        <MentionChip kinds={[kind(() => ({ status: "deleted" }))]} kind="page" id="p3" label="Gone" />
      </LabelsContext.Provider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("Deleted")).toBeDefined();
  });

  it("while pending shows a neutral placeholder, never the stored title; the accessible name equals the visible text", async () => {
    vi.useFakeTimers();
    render(
      <LabelsContext.Provider value={EN_LABELS}>
        <MentionChip kinds={[kind(() => new Promise<never>(() => {}))]} kind="page" id="pending-1" label="Secret title" />
      </LabelsContext.Provider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByText("Secret title")).toBeNull();
    const chip = screen.getByLabelText("…");
    expect(chip.textContent).toBe("…");
  });

  it("a kind without renderChip keeps showing its stored label", () => {
    render(
      <LabelsContext.Provider value={EN_LABELS}>
        <MentionChip kinds={[{ id: "date", label: "Date", search: async () => [] }]} kind="date" id="2026-12-24" label="2026-12-24" />
      </LabelsContext.Provider>,
    );
    expect(screen.getByText("2026-12-24")).toBeDefined();
  });
});

it("reports partial failures and retries on reopen", async () => {
  vi.useFakeTimers();
  const kinds = sixKinds().slice(0, 2);
  vi.mocked(kinds[0]!.search).mockRejectedValueOnce(new Error("offline"));
  const { getByText } = render(<EditorContext.Provider value={FAKE_CTX}>
    <MentionMenu kinds={kinds}>{({ items, failedKinds }) => <span>{items.length}/{failedKinds?.join()}</span>}</MentionMenu>
  </EditorContext.Provider>);
  act(() => openWith());
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  const first = document.querySelector("span")?.textContent;
  act(() => captured!.onUpdate({ open: false, query: "", range: null, rect: null }));
  act(() => openWith());
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  expect(kinds[0]!.search).toHaveBeenCalledTimes(2);
  expect(first).toBe("1/person");
  getByText("2/");
  act(() => { press("Tab"); });
  getByText("2/");
  await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  getByText("1/");
});
