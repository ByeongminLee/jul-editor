import { sanitizeColorToken } from "./inline-style.js";
import { newId } from "../../model/id.js";
import type { Block, Json } from "../../model/types.js";
import { singleColumnCells } from "../../model/column-width.js";
import { blockTableGrid } from "../table-serde.js";
import { trimEdgeWhitespace } from "./context.js";
import type { Ctx } from "./context.js";
import { convertInlineChildren } from "./inlines.js";

function rowHeight(el: Element): number | undefined {
  const style = (el as HTMLElement).style?.height ?? "";
  if (!style.endsWith("px")) return undefined;
  const value = Number(style.slice(0, -2));
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function tableBlockFromEl(table: Element, ctx: Ctx): Block {
  const rows: Element[] = [];
  let sawThead = false;
  for (const child of Array.from(table.children)) {
    if (child.tagName === "THEAD") {
      sawThead = true;
      for (const tr of Array.from(child.children)) if (tr.tagName === "TR") rows.push(tr);
    } else if (child.tagName === "TBODY" || child.tagName === "TFOOT") {
      for (const tr of Array.from(child.children)) if (tr.tagName === "TR") rows.push(tr);
    } else if (child.tagName === "TR") {
      rows.push(child);
    }
  }
  const firstRowAllTh = rows.length > 0 && Array.from(rows[0]!.children).every((c) => c.tagName === "TH");
  const headerRow = sawThead || firstRowAllTh;
  const props: Record<string, Json> = { headerRow };
  if (table.hasAttribute("data-jul-editor-row-numbers")) props.rowNumbers = true;
  if (table.hasAttribute("data-jul-editor-sticky-header")) props.stickyHeader = true;
  if (table.hasAttribute("data-jul-editor-sticky-first-column")) props.stickyFirstColumn = true;
  const block: Block = { id: newId(), type: "table", props };
  const rowBlocks = rows.map((tr) => rowBlockFromEl(tr, ctx));
  if (rowBlocks.length) block.children = rowBlocks;
  // <colgroup><col> widths land on the top row's single-column cells (one width per column).
  const colgroup = Array.from(table.children).find((c) => c.tagName === "COLGROUP");
  const widths = colgroup ? Array.from(colgroup.children).filter((c) => c.tagName === "COL").map(parseColWidth) : [];
  if (widths.some((w) => w !== undefined)) {
    // Each column's width goes to its topmost single-column cell: the same cell the column width rule reads.
    const grid = blockTableGrid(block, ctx.registry);
    const byId = new Map(rowBlocks.flatMap((r) => r.children ?? []).map((c) => [c.id, c]));
    widths.forEach((w, col) => {
      const target = w === undefined ? undefined : byId.get(singleColumnCells(grid, col)[0]?.cellId ?? "");
      if (target && w !== undefined) target.props.width = w;
    });
  }
  return block;
}

/** A pasted column width: a plain number of px (style "width:120px" or attribute width="120"), rounded and clamped to 48..1200. Anything else is dropped. */
function parseColWidth(col: Element): number | undefined {
  const style = /(?:^|;)\s*width\s*:\s*(\d+(?:\.\d+)?)px\s*(?:;|$)/i.exec(col.getAttribute("style") ?? "");
  const attr = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/i.exec(col.getAttribute("width") ?? "");
  const raw = style?.[1] ?? attr?.[1];
  if (raw === undefined) return undefined;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return undefined;
  return Math.min(1200, Math.max(48, n));
}

/** reads a <td>/<th>'s own `colspan`/`rowspan` attribute back, clamped
 * to a sane positive integer (<= 100 -- an adversarial/malformed paste could
 * otherwise hand the model an enormous or negative span). */
function clampSpanAttr(v: string | null): number {
  const n = v ? parseInt(v, 10) : 1;
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, 100);
}

function rowBlockFromEl(tr: Element, ctx: Ctx): Block {
  const cells = Array.from(tr.children)
    .filter((c) => c.tagName === "TD" || c.tagName === "TH")
    .map((cell) => {
      const colspan = clampSpanAttr(cell.getAttribute("colspan"));
      const rowspan = clampSpanAttr(cell.getAttribute("rowspan"));
      const props: Record<string, Json> = {};
      if (colspan !== 1) props.colspan = colspan;
      if (rowspan !== 1) props.rowspan = rowspan;
      const bg = sanitizeColorToken(cell.getAttribute("data-jul-editor-block-bg"));
      if (bg && bg !== "default") props.backgroundColor = bg;
      return {
        id: newId(),
        type: "tableCell",
        props,
        content: trimEdgeWhitespace(convertInlineChildren(Array.from(cell.childNodes), [], ctx)),
      };
    });
  const height = rowHeight(tr);
  return { id: newId(), type: "tableRow", props: height === undefined ? {} : { height }, children: cells };
}
