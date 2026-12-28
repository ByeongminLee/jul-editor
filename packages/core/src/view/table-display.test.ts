// @vitest-environment jsdom
// row numbers (computed, never stored), cell background (palette token),
// sticky flags, read-only refusal, and undo in one step.
import { beforeEach, describe, expect, it } from "vitest";
import { coreRegistry } from "../model/builtins.js";
import { columnWidths } from "../model/column-width.js";
import { fromDoc } from "../store/store.js";
import { canMergeCells } from "../index.js";
import { buildAddRowOps, tableGrid } from "../store/table.js";
import type { Block, Doc } from "../model/types.js";
import { createEditor } from "./editor.js";
import type { Editor } from "./editor.js";

const cell = (id: string, text = ""): Block => ({ id, type: "tableCell", props: {}, content: text ? [{ type: "text", text }] : [] });
const row = (id: string, ...cells: Block[]): Block => ({ id, type: "tableRow", props: {}, children: cells });

function tableDoc(headerRow = true, props: Record<string, boolean> = {}): Doc {
  return {
    version: 1,
    blocks: [
      {
        id: "t1",
        type: "table",
        props: { headerRow, ...props },
        children: [
          row("r0", cell("h0", "H0"), cell("h1", "H1")),
          row("r1", cell("a1", "A1"), cell("b1", "B1")),
          row("r2", cell("a2", "A2"), cell("b2", "B2")),
          row("r3", cell("a3", "A3"), cell("b3", "B3")),
        ],
      },
    ],
  };
}

function setup(doc: Doc, readOnly = false): { editor: Editor; element: HTMLElement } {
  const element = document.createElement("div");
  document.body.appendChild(element);
  const editor = createEditor({ element, registry: coreRegistry, defaultValue: doc, readOnly });
  return { editor, element };
}

function caretIn(editor: Editor, cellId: string): void {
  editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: cellId, offset: 0 }, focus: { blockId: cellId, offset: 0 } }));
}

/** The row numbers as the view shows them, in DOM order (empty string = no number). */
function shownNumbers(element: HTMLElement): string[] {
  return Array.from(element.querySelectorAll("[data-type=tableRow]")).map((el) => el.getAttribute("data-jul-editor-row-number") ?? "");
}

function cellEl(element: HTMLElement, id: string): HTMLElement {
  return element.querySelector(`[data-id="${id}"]`) as HTMLElement;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("row numbers", () => {
  it("numbers body rows from 1 and skips the header row", () => {
    const { element } = setup(tableDoc(true));
    expect(shownNumbers(element)).toEqual(["", "1", "2", "3"]);
  });

  it("numbers every row when the table has no header row", () => {
    const { element } = setup(tableDoc(false));
    expect(shownNumbers(element)).toEqual(["1", "2", "3", "4"]);
  });

  it("is recomputed after add, move and delete (nothing stored in cells)", () => {
    const { editor, element } = setup(tableDoc(true));
    caretIn(editor, "a2");
    editor.update((tx) => tx.addRowAfter("a2"));
    expect(shownNumbers(element)).toEqual(["", "1", "2", "3", "4"]);
    editor.update((tx) => tx.moveRow("t1", 3, 1));
    expect(shownNumbers(element)).toEqual(["", "1", "2", "3", "4"]);
    editor.update((tx) => tx.deleteRow("b2"));
    expect(shownNumbers(element)).toEqual(["", "1", "2", "3"]);
    for (const b of editor.getDoc().blocks[0]!.children ?? []) {
      for (const c of b.children ?? []) expect(JSON.stringify(c)).not.toMatch(/row-?number|rowNumber/i);
    }
  });

  it("row numbers stay correct with a merged cell spanning rows", () => {
    const { editor, element } = setup(tableDoc(true));
    editor.update((tx) => tx.mergeCells("t1", 1, 0, 2, 0));
    // rows are still numbered per row block; the spanning cell does not change the count
    expect(shownNumbers(element)).toEqual(["", "1", "2", "3"]);
  });

  it("is a table flag: toggling it only sets the table attribute, and undo reverts it", () => {
    const { editor, element } = setup(tableDoc(true));
    caretIn(editor, "a1");
    const table = element.querySelector("[data-type=table]") as HTMLElement;
    expect(table.hasAttribute("data-jul-editor-row-numbers")).toBe(false);
    editor.commands.toggleRowNumbers();
    expect(table.hasAttribute("data-jul-editor-row-numbers")).toBe(true);
    expect(editor.getDoc().blocks[0]!.props).toMatchObject({ rowNumbers: true });
    editor.commands.undo();
    expect(table.hasAttribute("data-jul-editor-row-numbers")).toBe(false);
  });

  it("sticky header and sticky first column are flags on the table", () => {
    const { editor, element } = setup(tableDoc(true));
    caretIn(editor, "a1");
    editor.commands.toggleStickyHeader();
    editor.commands.toggleStickyFirstColumn();
    const table = element.querySelector("[data-type=table]") as HTMLElement;
    expect(table.hasAttribute("data-jul-editor-sticky-header")).toBe(true);
    expect(table.hasAttribute("data-jul-editor-sticky-first-column")).toBe(true);
  });

  it("old documents without the flags render unchanged (no attributes, no props stored)", () => {
    const { editor, element } = setup(tableDoc(true));
    expect(element.querySelector("[data-type=table]")!.hasAttribute("data-jul-editor-row-numbers")).toBe(false);
    expect(editor.getDoc().blocks[0]!.props).toEqual({});
  });
});

describe("cell background", () => {
  it("applies a palette token to the selected cells in one step and undo reverts it in one step", () => {
    const { editor, element } = setup(tableDoc(true));
    editor.update((tx) => tx.setSelection({ type: "cells", tableId: "t1", anchor: [1, 0], focus: [2, 1] }));
    editor.commands.setCellBackground("yellow");
    for (const id of ["a1", "b1", "a2", "b2"]) expect(cellEl(element, id).getAttribute("data-jul-editor-block-bg")).toBe("yellow");
    expect(cellEl(element, "h0").hasAttribute("data-jul-editor-block-bg")).toBe(false);
    editor.commands.undo();
    expect(cellEl(element, "a1").hasAttribute("data-jul-editor-block-bg")).toBe(false);
  });

  it("clears with null and ignores a token outside the palette", () => {
    const { editor, element } = setup(tableDoc(true));
    caretIn(editor, "a1");
    editor.commands.setCellBackground("blue");
    editor.commands.setCellBackground("#00ff00");
    expect(cellEl(element, "a1").getAttribute("data-jul-editor-block-bg")).toBe("blue");
    editor.commands.setCellBackground(null);
    expect(cellEl(element, "a1").hasAttribute("data-jul-editor-block-bg")).toBe(false);
  });

  it("is refused in read-only mode (document unchanged)", () => {
    const { editor, element } = setup(tableDoc(true), true);
    caretIn(editor, "a1");
    const before = JSON.stringify(editor.getDoc());
    editor.commands.setCellBackground("red");
    editor.commands.toggleRowNumbers();
    expect(JSON.stringify(editor.getDoc())).toBe(before);
    expect(cellEl(element, "a1").hasAttribute("data-jul-editor-block-bg")).toBe(false);
  });
});

describe("column widths", () => {
  function widthTable(): Doc {
    return {
      version: 1,
      blocks: [
        {
          id: "t1",
          type: "table",
          props: {},
          children: [
            row("r0", cell("h0", "H0"), cell("h1", "H1")),
            row("r1", cell("a1", "A1"), cell("b1", "B1")),
          ],
        },
      ],
    };
  }
  const colVar = (el: HTMLElement, id: string) => (el.querySelector(`[data-id="${id}"]`) as HTMLElement).style.getPropertyValue("--jul-col-width");

  it("sets the column width as the table's track for that column, in one undo step", () => {
    const { editor, element } = setup(widthTable());
    const tracks = () => element.querySelector<HTMLElement>("[data-type=table]")!.style.getPropertyValue("--jul-tracks");
    caretIn(editor, "h1");
    editor.commands.setColumnWidth(1, 220);
    expect(tracks()).toBe("auto 220px");
    expect(editor.getDoc().blocks[0]!.children![0]!.children![1]!.props).toMatchObject({ width: 220 });
    editor.commands.undo();
    expect(tracks()).toBe("auto auto");
  });

  it("resetColumnWidths clears every width", () => {
    const { editor, element } = setup(widthTable());
    caretIn(editor, "h1");
    editor.commands.setColumnWidth(0, 100);
    editor.commands.setColumnWidth(1, 200);
    editor.commands.resetColumnWidths();
    expect(colVar(element, "h0")).toBe("");
    expect(colVar(element, "b1")).toBe("");
  });

  it("is refused in read-only mode", () => {
    const { editor, element } = setup(widthTable(), true);
    caretIn(editor, "h1");
    editor.commands.setColumnWidth(1, 220);
    expect(colVar(element, "b1")).toBe("");
  });
});

describe("column widths survive row edits, one undo step each", () => {
  /** Widths read from the model through the shared rule (null = automatic). */
  function widthsOf(editor: Editor): (number | null)[] {
    return columnWidths(tableGrid(fromDoc(editor.getDoc(), coreRegistry), coreRegistry, "t1"));
  }

  function withWidths(): { editor: Editor; element: HTMLElement } {
    const ctx = setup(tableDoc(true));
    caretIn(ctx.editor, "h0");
    ctx.editor.commands.setColumnWidth(0, 100);
    ctx.editor.commands.setColumnWidth(1, 200);
    return ctx;
  }

  it("starts from widths 100 and 200", () => {
    expect(widthsOf(withWidths().editor)).toEqual([100, 200]);
  });

  it("add row above the first row keeps both widths, and undo restores the table in one step", () => {
    const { editor } = withWidths();
    caretIn(editor, "h0");
    editor.commands.addRowBefore();
    expect(widthsOf(editor)).toEqual([100, 200]);
    editor.commands.undo();
    expect(widthsOf(editor)).toEqual([100, 200]);
    expect(editor.getDoc().blocks[0]!.children!.length).toBe(4);
  });

  it("delete the first row keeps both widths, and undo restores them in one step", () => {
    const { editor } = withWidths();
    caretIn(editor, "h0");
    editor.commands.deleteRow();
    expect(widthsOf(editor)).toEqual([100, 200]);
    editor.commands.undo();
    expect(widthsOf(editor)).toEqual([100, 200]);
    expect(editor.getDoc().blocks[0]!.children!.length).toBe(4);
  });

  it("move the first row down keeps both widths, and undo restores them in one step", () => {
    const { editor } = withWidths();
    caretIn(editor, "h0");
    editor.commands.moveRowDown();
    expect(widthsOf(editor)).toEqual([100, 200]);
    editor.commands.undo();
    expect(widthsOf(editor)).toEqual([100, 200]);
  });

  it("merge the first row across both columns keeps both widths on the rows below, and undo restores them in one step", () => {
    const { editor } = withWidths();
    editor.update((tx) => tx.setSelection({ type: "cells", tableId: "t1", anchor: [0, 0], focus: [0, 1] }));
    editor.commands.mergeCells();
    expect(widthsOf(editor)).toEqual([100, 200]);
    editor.commands.undo();
    expect(widthsOf(editor)).toEqual([100, 200]);
    expect(editor.getDoc().blocks[0]!.children![0]!.children!.length).toBe(2);
  });
});

describe("grid placement values", () => {
  /** What the stylesheet lays out from: each row's --jul-row, each cell's --jul-col/--jul-colspan/--jul-rowspan. */
  function placed(element: HTMLElement): { rows: string[]; cells: Record<string, string> } {
    const rows = Array.from(element.querySelectorAll<HTMLElement>("[data-type=tableRow]")).map((r) => r.style.getPropertyValue("--jul-row"));
    const cells: Record<string, string> = {};
    for (const c of Array.from(element.querySelectorAll<HTMLElement>("[data-type=tableCell]"))) {
      const id = c.getAttribute("data-id")!;
      cells[id] = ["--jul-col", "--jul-colspan", "--jul-rowspan"].map((k) => c.style.getPropertyValue(k)).join("/");
    }
    return { rows, cells };
  }

  function mergeMiddle(editor: Editor) {
    editor.update((tx) => tx.setSelection({ type: "cells", tableId: "t1", anchor: [1, 0], focus: [2, 1] }));
    editor.commands.mergeCells();
  }

  it("places every row and cell in its grid position, and gives the table one track per column", () => {
    const { editor, element } = setup(tableDoc(true));
    expect(placed(element).rows).toEqual(["1", "2", "3", "4"]);
    expect(placed(element).cells.h1).toBe("2/1/1");
    expect(placed(element).cells.b3).toBe("2/1/1");
    expect(element.querySelector<HTMLElement>("[data-type=table]")!.style.getPropertyValue("--jul-tracks")).toBe("auto auto");
    caretIn(editor, "h0");
    editor.commands.setColumnWidth(0, 100);
    expect(element.querySelector<HTMLElement>("[data-type=table]")!.style.getPropertyValue("--jul-tracks")).toBe("100px auto");
  });

  it("a 2x2 merge in the middle: the anchor spans two columns and two rows, the covered cells are gone", () => {
    const { editor, element } = setup(tableDoc(true));
    mergeMiddle(editor);
    const p = placed(element);
    expect(p.cells.a1).toBe("1/2/2");
    expect(p.cells.b1).toBeUndefined();
    expect(p.cells.a2).toBeUndefined();
    expect(p.cells.a3).toBe("1/1/1");
    expect(p.rows).toEqual(["1", "2", "3", "4"]);
  });

  it("inserting a row above the first row renumbers the rows and leaves the cells' columns alone", () => {
    const { editor, element } = setup(tableDoc(true));
    const before = placed(element).cells;
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "h0", offset: 0 }, focus: { blockId: "h0", offset: 0 } }));
    editor.commands.addRowBefore();
    const after = placed(element);
    expect(after.rows).toEqual(["1", "2", "3", "4", "5"]);
    for (const id of Object.keys(before)) expect(after.cells[id], id).toBe(before[id]);
  });

  it("deleting a column moves the cells right of it one column left", () => {
    const { editor, element } = setup(tableDoc(true));
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "h0", offset: 0 }, focus: { blockId: "h0", offset: 0 } }));
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "h1", offset: 0 }, focus: { blockId: "h1", offset: 0 } }));
    editor.commands.deleteColumn();
    expect(placed(element).cells.a1).toBe("1/1/1");
    expect(placed(element).cells.b1).toBeUndefined();
  });

  it("moving the first row down swaps the row numbers of the two rows", () => {
    const { editor, element } = setup(tableDoc(true));
    editor.update((tx) => tx.setSelection({ type: "text", anchor: { blockId: "h0", offset: 0 }, focus: { blockId: "h0", offset: 0 } }));
    editor.commands.moveRowDown();
    const p = placed(element);
    expect(p.rows).toEqual(["1", "2", "3", "4"]);
    expect(p.cells.h0).toBe("1/1/1");
    expect(element.querySelectorAll("[data-type=tableRow]")[1]!.getAttribute("data-id")).toBe("r0");
  });

  it("undo of a merge puts the spans and the covered cells back", () => {
    const { editor, element } = setup(tableDoc(true));
    mergeMiddle(editor);
    editor.commands.undo();
    const p = placed(element);
    expect(p.cells.a1).toBe("1/1/1");
    expect(p.cells.b1).toBe("2/1/1");
  });

  it("a remote insert of a row above the first row renumbers the rows the same way", () => {
    const { editor, element } = setup(tableDoc(true));
    const copy = fromDoc(editor.getDoc(), coreRegistry);
    const res = buildAddRowOps(copy, coreRegistry, "h0", true)!;
    editor.applyRemote(res.ops);
    expect(placed(element).rows).toEqual(["1", "2", "3", "4", "5"]);
    expect(placed(element).cells.h0).toBe("1/1/1");
  });
});

it("tabs past covered rows in both directions", () => {
  const { editor, element } = setup(tableDoc());
  const tab = (shiftKey = false) => element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true }));
  editor.update((tx) => tx.mergeCells("t1", 1, 0, 2, 1));
  tab();
  expect(editor.getState().selection).toMatchObject({ anchor: { blockId: "a3", offset: 2 } });
  tab(true);
  expect(editor.getState().selection).toMatchObject({ anchor: { blockId: "a1" } });
  editor.destroy();
});

it("appends the full grid width after a merged last cell", () => {
  const { editor, element } = setup(tableDoc());
  editor.update((tx) => tx.mergeCells("t1", 3, 0, 3, 1));
  const before = editor.getDoc();
  element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
  const added = editor.getDoc().blocks[0]!.children![4]!;
  expect(added.children).toHaveLength(2);
  expect(editor.getState().selection).toMatchObject({ anchor: { blockId: added.children![0]!.id, offset: 0 } });
  editor.commands.undo();
  expect(editor.getDoc()).toEqual(before);
  editor.destroy();
});

it("allows merging only complete rectangles of multiple cells", () => {
  const { editor } = setup(tableDoc());
  const can = (anchor: [number, number], focus: [number, number]) =>
    canMergeCells(editor.getState().store, coreRegistry, { type: "cells", tableId: "t1", anchor, focus });
  expect(can([1, 0], [1, 0])).toBe(false);
  expect(can([2, 0], [1, 0])).toBe(true);
  editor.update((tx) => tx.mergeCells("t1", 1, 0, 2, 0));
  expect(can([1, 0], [2, 0])).toBe(false);
  expect(can([2, 0], [2, 1])).toBe(false);
  expect(can([1, 0], [2, 1])).toBe(true);
  editor.destroy();
});
