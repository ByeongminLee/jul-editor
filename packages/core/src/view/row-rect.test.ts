// @vitest-environment jsdom
// Layout: a table row is display: contents, so its own box is all zero.
// rowRect() is the union of the cells that cover the row (its own cells, or the
// rowspan cells that cross it when it has none of its own).
import { describe, expect, it } from "vitest";
import { rowRect, unionRects } from "./row-rect.js";

function rect(left: number, top: number, width: number, height: number) {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

/** A table DOM: rows of cells. Each cell gets a fixed box so getBoundingClientRect is deterministic. */
function table(rows: { cells: { id: string; rowspan?: number; box: [number, number, number, number] }[] }[]): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = `<div data-type="table"><div data-jul-editor-children=""></div></div>`;
  const children = root.querySelector("[data-type=table] > [data-jul-editor-children]")!;
  rows.forEach((row, r) => {
    const rowEl = document.createElement("div");
    rowEl.setAttribute("data-type", "tableRow");
    rowEl.setAttribute("data-id", `row${r}`);
    rowEl.innerHTML = `<div data-jul-editor-children=""></div>`;
    const kids = rowEl.querySelector("[data-jul-editor-children]")!;
    for (const c of row.cells) {
      const cellEl = document.createElement("div");
      cellEl.setAttribute("data-type", "tableCell");
      cellEl.setAttribute("data-id", c.id);
      if (c.rowspan && c.rowspan > 1) cellEl.setAttribute("data-jul-editor-rowspan", String(c.rowspan));
      const [l, t, w, h] = c.box;
      (cellEl as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => rect(l, t, w, h);
      kids.appendChild(cellEl);
    }
    children.appendChild(rowEl);
  });
  document.body.appendChild(root);
  return root.querySelector("[data-type=table]") as HTMLElement;
}

describe("unionRects", () => {
  it("is the smallest box holding every rect", () => {
    expect(unionRects([rect(10, 20, 50, 10), rect(60, 15, 40, 30)])).toEqual({ left: 10, top: 15, width: 90, height: 30, right: 100, bottom: 45 });
  });

  it("is null for no rects", () => {
    expect(unionRects([])).toBeNull();
  });
});

describe("rowRect", () => {
  it("is the union of the row's own cells", () => {
    const t = table([{ cells: [{ id: "a", box: [0, 0, 100, 30] }, { id: "b", box: [100, 0, 80, 40] }] }]);
    const row = t.querySelector("[data-type=tableRow]") as HTMLElement;
    expect(rowRect(row)).toEqual({ left: 0, top: 0, width: 180, height: 40, right: 180, bottom: 40 });
  });

  it("uses the rowspan cell that crosses a row with no cells of its own", () => {
    const t = table([
      { cells: [{ id: "a", rowspan: 3, box: [0, 0, 100, 60] }, { id: "b", box: [100, 0, 80, 30] }] },
      { cells: [{ id: "c", box: [100, 30, 80, 30] }] },
      { cells: [] },
    ]);
    const empty = t.querySelectorAll("[data-type=tableRow]")[2] as HTMLElement;
    expect(rowRect(empty)).toEqual({ left: 0, top: 0, width: 100, height: 60, right: 100, bottom: 60 });
  });

  it("is null for a row outside any table", () => {
    const row = document.createElement("div");
    row.setAttribute("data-type", "tableRow");
    expect(rowRect(row)).toBeNull();
  });
});
