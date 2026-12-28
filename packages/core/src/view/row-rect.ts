// Rects for table rows. A tableRow is display: contents in the live
// editor, so its own box is all zero. A row's rect is the union of the cells that
// cover it: its own cells, or, for a row with none (fully covered by rowspans
// from above), the rowspan cells that cross it.

import { ROWSPAN_ATTR } from "./dom.js";

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** The smallest rect holding every given rect; null for none. */
export function unionRects(rects: readonly RectLike[]): RectLike | null {
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.right));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

/** A tableRow element's rect, from the cells that cover it. */
export function rowRect(row: Element): RectLike | null {
  const table = row.closest('[data-type="table"]');
  if (!table) return null;
  const rows = Array.from(table.querySelectorAll(':scope > [data-jul-editor-children] > [data-type="tableRow"]'));
  const index = rows.indexOf(row);
  if (index < 0) return null;
  const own = Array.from(row.querySelectorAll(':scope > [data-jul-editor-children] > [data-type="tableCell"]'));
  if (own.length > 0) return unionRects(own.map((c) => c.getBoundingClientRect()));
  const covering = Array.from(table.querySelectorAll('[data-type="tableCell"]')).filter((cell) => {
    const owner = rows.indexOf(cell.closest('[data-type="tableRow"]')!);
    const span = Number(cell.getAttribute(ROWSPAN_ATTR) ?? 1);
    return owner >= 0 && owner <= index && index < owner + span;
  });
  return unionRects(covering.map((c) => c.getBoundingClientRect()));
}

/** The rect of any rendered block: a tableRow uses rowRect, everything else its own box. */
export function blockRect(el: Element): RectLike | null {
  if (el.getAttribute("data-type") === "tableRow") return rowRect(el);
  return el.getBoundingClientRect();
}
