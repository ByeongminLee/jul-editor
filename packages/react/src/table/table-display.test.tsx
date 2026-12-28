// React surface: row-number and sticky toggles, cell background picker,
// read-only, KO/EN labels, keyboard-reachable native buttons, colour contrast.
import type { Doc } from "@jul-editor/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Editor, useEditor } from "..";
import { CellBackgroundButtons, ToggleRowNumbers, ToggleStickyFirstColumn, ToggleStickyHeader } from "./";
import { CELL_BACKGROUND_FILLS, CELL_BACKGROUND_TOKENS, CELL_TEXT_COLOR } from "./cell-background.js";

afterEach(() => {
  cleanup();
  delete (globalThis as { __testEditor?: unknown }).__testEditor;
});

function Probe() {
  (globalThis as { __testEditor?: unknown }).__testEditor = useEditor();
  return null;
}
const testEditor = () => (globalThis as { __testEditor?: ReturnType<typeof useEditor> }).__testEditor!;

function doc(): Doc {
  const cell = (id: string, text: string) => ({ id, type: "tableCell", props: {}, content: [{ type: "text" as const, text }] });
  return {
    version: 1,
    blocks: [
      {
        id: "t1",
        type: "table",
        props: {},
        children: [
          { id: "r1", type: "tableRow", props: {}, children: [cell("a1", "A1"), cell("b1", "B1")] },
          { id: "r2", type: "tableRow", props: {}, children: [cell("a2", "A2"), cell("b2", "B2")] },
        ],
      },
    ],
  };
}

function setup(readOnly = false, locale: "en" | "ko" = "en") {
  return render(
    <Editor defaultValue={doc()} readOnly={readOnly} locale={locale}>
      <Editor.Content />
      <Probe />
      <ToggleRowNumbers />
      <ToggleStickyHeader />
      <ToggleStickyFirstColumn />
      <CellBackgroundButtons />
    </Editor>,
  );
}

function caretIn(id: string) {
  act(() => {
    const point = { blockId: id, offset: 0 };
    testEditor().update((tx) => tx.setSelection({ type: "text", anchor: point, focus: point }));
  });
}

describe("table display toggles", () => {
  it("row numbers toggles aria-pressed and stores a table flag", () => {
    setup();
    caretIn("a1");
    const button = screen.getByRole("button", { name: "Row numbers" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(testEditor().getDoc().blocks[0]!.props).toMatchObject({ rowNumbers: true });
  });

  it("sticky header and first column are flags too", () => {
    setup();
    caretIn("a1");
    fireEvent.click(screen.getByRole("button", { name: "Sticky header row" }));
    fireEvent.click(screen.getByRole("button", { name: "Sticky first column" }));
    expect(testEditor().getDoc().blocks[0]!.props).toMatchObject({ stickyHeader: true, stickyFirstColumn: true });
  });

  it("is disabled outside a table", () => {
    setup();
    expect((screen.getByRole("button", { name: "Row numbers" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is disabled in read-only mode", () => {
    setup(true);
    caretIn("a1");
    expect((screen.getByRole("button", { name: "Row numbers" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Yellow" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows KO labels with locale ko", () => {
    setup(false, "ko");
    expect(screen.getByRole("button", { name: "행 번호" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "셀 배경" })).toBeTruthy();
  });
});

describe("cell background picker", () => {
  it("is a labelled group of native buttons, each with a text name (colour is not the only signal)", () => {
    setup();
    const group = screen.getByRole("group", { name: "Cell background" });
    const buttons = Array.from(group.querySelectorAll("button"));
    expect(buttons.map((b) => b.textContent)).toEqual(["Gray", "Brown", "Orange", "Yellow", "Green", "Blue", "Purple", "Pink", "Red", "No background"]);
    for (const b of buttons) expect(b.getAttribute("type")).toBe("button");
  });

  it("applies the chosen colour to the selected cells and reflects it in aria-pressed", () => {
    const { container } = setup();
    act(() => {
      testEditor().update((tx) => tx.setSelection({ type: "cells", tableId: "t1", anchor: [0, 0], focus: [1, 0] }));
    });
    fireEvent.click(screen.getByRole("button", { name: "Blue" }));
    expect(screen.getByRole("button", { name: "Blue" }).getAttribute("aria-pressed")).toBe("true");
    const a1 = container.querySelector('[data-id="a1"]')!;
    const a2 = container.querySelector('[data-id="a2"]')!;
    expect(a1.getAttribute("data-jul-editor-block-bg")).toBe("blue");
    expect(a2.getAttribute("data-jul-editor-block-bg")).toBe("blue");
    expect(container.querySelector('[data-id="b1"]')!.hasAttribute("data-jul-editor-block-bg")).toBe(false);
  });
});

describe("palette contrast", () => {
  function contrast(a: string, b: string): number {
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    };
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  }
  it("every palette fill keeps the text at least 4.5:1 in light and in dark", () => {
    for (const token of CELL_BACKGROUND_TOKENS) {
      expect(contrast(CELL_BACKGROUND_FILLS[token].light, CELL_TEXT_COLOR.light), `${token} light`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(CELL_BACKGROUND_FILLS[token].dark, CELL_TEXT_COLOR.dark), `${token} dark`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
