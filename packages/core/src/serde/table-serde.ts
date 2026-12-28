// The `table` block's own
// toMarkdown/toHTML/toText hooks, attached onto the SAME spec object
// model/builtins.ts exports (defineBlock returns its own argument -- see
// builtins-serde.ts's own header comment for why hooks live in serde/ and
// not model/). Split into its own file -- see
// the side-effecting `import "./table-serde.js"` at the bottom of
// builtins-serde.ts (same pattern as media-serde.ts).
//
// colspan/rowspan-aware: GFM markdown tables have no way to express spans
// (toMarkdown writes the anchor's content in the anchor's own position and
// leaves every position its span covers blank, reporting the lossy
// 'table-span'); toHTML emits real colspan/rowspan attributes (only when
// >1, clamped/validated -- see clampSpan) and skips a covered position
// entirely (no <td>/<th> of its own, exactly like real HTML); toText lays
// out the same grid (tab-joined, blank at a covered position).

import { COLOR_PALETTE, table } from "../model/builtins.js";
import { getProp } from "../model/canonical.js";
import { columnWidths } from "../model/column-width.js";
import { spanGrid } from "../model/table-grid.js";
import type { Registry } from "../model/schema.js";
import type { Block, Inline } from "../model/types.js";
import { renderInlineListHtml } from "./inline-html.js";
import { renderInlineListMd } from "./inline-md.js";

function pad(ctx: { indent: number }): string {
  return "  ".repeat(ctx.indent);
}


interface GridCell {
  cellId: string;
  content: Inline[];
  /** palette token from the cell's backgroundColor (never "default"). */
  bg?: string;
  /** the cell's own width prop (px), read as a column width only from the top row. */
  width?: number;
  isAnchor: boolean;
  colspan: number;
  rowspan: number;
}

/** Column widths (px) by grid column, by the shared column width rule (model/column-width.ts). null = automatic. */
function widthsOf(block: Block, registry: Registry): (number | null)[] {
  return columnWidths(blockTableGrid(block, registry));
}

function numberProp(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** A stored backgroundColor that is a real palette name (not "default"), else undefined. */
function paletteBg(v: unknown): string | undefined {
  return typeof v === "string" && v !== "default" && (COLOR_PALETTE as readonly string[]).includes(v) ? v : undefined;
}

/** Presence-only display flags on the table element (see view/dom.ts). */
function tableFlagAttrs(block: Block, registry: Registry): string {
  let out = "";
  if (getProp<boolean>(block, "rowNumbers", registry) === true) out += " data-jul-editor-row-numbers";
  if (getProp<boolean>(block, "stickyHeader", registry) === true) out += " data-jul-editor-sticky-header";
  if (getProp<boolean>(block, "stickyFirstColumn", registry) === true) out += " data-jul-editor-sticky-first-column";
  return out;
}

/** Same HTML-table-layout-algorithm grid store/table.ts's `tableGrid`
 * computes over a normalized Store, but over a plain Block tree instead (a
 * `table` Block handed to toMarkdown/toHTML/toText is already the whole
 * materialized tree, not a Store) -- kept as its own small copy rather than
 * importing store/ from serde/ (serde only ever depends on model/, by
 * design: it must stay usable from plain node with no Store/view at all). */
export function blockTableGrid(tableBlock: Block, registry: Registry): (GridCell | null)[][] {
  const rows = tableBlock.children ?? [];
  const cellOf = new Map<string, Block>();
  for (const row of rows) for (const cell of row.children ?? []) cellOf.set(cell.id, cell);
  return spanGrid(rows.length, (r, visit) => {
    for (const cell of rows[r]!.children ?? []) {
      visit({ id: cell.id, colspan: getProp<number>(cell, "colspan", registry) ?? 1, rowspan: getProp<number>(cell, "rowspan", registry) ?? 1, width: numberProp(cell.props?.width) });
    }
  }).map((row) => row.map((g) => {
    if (!g) return null;
    const cell = cellOf.get(g.cellId)!;
    return { cellId: g.cellId, content: cell.content ?? [], bg: paletteBg(cell.props?.backgroundColor), width: g.width, isAnchor: g.isAnchor, colspan: g.colspan, rowspan: g.rowspan };
  }));
}

table.toMarkdown = (block, ctx) => {
  const headerRow = getProp<boolean>(block, "headerRow", ctx.registry) ?? true;
  const rows = block.children ?? [];
  if (rows.length === 0) return "";
  if (!headerRow) ctx.lossy("no-header-row");
  if (getProp<boolean>(block, "rowNumbers", ctx.registry) === true) ctx.lossy("table-row-numbers");
  if (widthsOf(block, ctx.registry).some((w) => w !== null)) ctx.lossy("column-width");
  if (getProp<boolean>(block, "stickyHeader", ctx.registry) === true || getProp<boolean>(block, "stickyFirstColumn", ctx.registry) === true) ctx.lossy("table-sticky");

  for (const row of rows) if (numberProp(row.props?.height) !== undefined) ctx.pushLossy(row.id, "tableRow", "row-height");

  const grid = blockTableGrid(block, ctx.registry);
  const cols = grid[0]?.length ?? 0;
  let hasSpan = false;
  for (const row of grid) for (const g of row) if (g && (g.colspan > 1 || g.rowspan > 1)) hasSpan = true;
  if (hasSpan) ctx.lossy("table-span");
  for (const row of grid) for (const g of row) if (g?.isAnchor && g.bg) ctx.pushLossy(g.cellId, "tableCell", "cell-background");
  (grid[0] ?? []).forEach((g) => {
    if (g?.isAnchor && g.colspan === 1 && g.width !== undefined) ctx.pushLossy(g.cellId, "tableCell", "column-width");
  });

  const cellText = (g: GridCell): string => {
    let text = renderInlineListMd(g.content, ctx.registry, ctx).replace(/\|/g, "\\|");
    if (/\n/.test(text)) {
      ctx.pushLossy(g.cellId, "tableCell", "cell-newline");
      text = text.replace(/\s*\n+\s*/g, " ");
    }
    return text.trim();
  };

  const rowLine = (r: number): string => {
    const texts: string[] = [];
    for (let c = 0; c < cols; c++) {
      const g = grid[r]?.[c];
      texts.push(g && g.isAnchor ? cellText(g) : "");
    }
    return `| ${texts.join(" | ")} |`;
  };

  const lines = [rowLine(0), `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`];
  for (let i = 1; i < rows.length; i++) lines.push(rowLine(i));
  return lines.join("\n");
};

table.toHTML = (block, ctx) => {
  const headerRow = getProp<boolean>(block, "headerRow", ctx.registry) ?? true;
  const rows = block.children ?? [];
  if (rows.length === 0) return `<table data-jul-editor-type="table"${tableFlagAttrs(block, ctx.registry)}></table>`;
  const grid = blockTableGrid(block, ctx.registry);

  const widths = widthsOf(block, ctx.registry);
  const colgroup = widths.some((w) => w !== null) ? `<colgroup>${widths.map((w) => (w === null ? "<col>" : `<col style="width:${w}px">`)).join("")}</colgroup>` : "";

  const renderRow = (r: number, cellTag: string): string => {
    const row = grid[r] ?? [];
    const cells: string[] = [];
    for (const g of row) {
      if (!g || !g.isAnchor) continue;
      const attrs = (g.colspan > 1 ? ` colspan="${g.colspan}"` : "") + (g.rowspan > 1 ? ` rowspan="${g.rowspan}"` : "") + (g.bg ? ` data-jul-editor-block-bg="${g.bg}"` : "");
      cells.push(`<${cellTag}${attrs}>${renderInlineListHtml(g.content, ctx.registry, ctx)}</${cellTag}>`);
    }
    const height = rows[r]!.props.height;
    const style = typeof height === "number" && Number.isFinite(height) && height > 0 ? ` style="height:${height}px"` : "";
    return `<tr${style}>${cells.join("")}</tr>`;
  };

  const thead = headerRow ? `<thead>${renderRow(0, "th")}</thead>` : "";
  const startBody = headerRow ? 1 : 0;
  let bodyRows = "";
  for (let r = startBody; r < rows.length; r++) bodyRows += renderRow(r, "td");
  return `<table data-jul-editor-type="table"${tableFlagAttrs(block, ctx.registry)}>${colgroup}${thead}<tbody>${bodyRows}</tbody></table>`;
};

table.toText = (block, ctx) => {
  const p = pad(ctx);
  const grid = blockTableGrid(block, ctx.registry);
  return grid.map((row) => p + row.map((g) => (g && g.isAnchor ? ctx.inlines(g.content) : "")).join("\t")).join("\n");
};
