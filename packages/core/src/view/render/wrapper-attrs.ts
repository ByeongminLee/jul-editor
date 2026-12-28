import { columnWidths } from "../../model/column-width.js";
import { isVoidBlockSpec } from "../../model/schema.js";
import type { Registry } from "../../model/schema.js";
import type { Block } from "../../model/types.js";
import { recordToBlock } from "../../store/store.js";
import { tableGrid } from "../../store/table.js";
import type { BlockRecord, Store } from "../../store/types.js";
import { BLOCK_BG_ATTR, BLOCK_COLOR_ATTR, FOCUSED_ATTR, RESERVED_WRAPPER_ATTRS, TEXT_ALIGN_ATTR } from "../dom.js";
import type { BlockEls, ViewRenderCtx } from "./types.js";

/** toggles FOCUSED_ATTR off the previously-focused block's wrapper (if
 * any) and onto `focusedId`'s (if any) -- a no-op when unchanged, so this is
 * safe to call on every selection change (view/index.ts's restoreSelection)
 * without ever producing a redundant DOM mutation. */
export function applyFocusedAttr(ctx: ViewRenderCtx, focusedId: string | null): void {
  if (ctx.focusedId === focusedId) return;
  if (ctx.focusedId) ctx.blockEls.get(ctx.focusedId)?.wrapper.removeAttribute(FOCUSED_ATTR);
  if (focusedId) ctx.blockEls.get(focusedId)?.wrapper.setAttribute(FOCUSED_ATTR, "");
  ctx.focusedId = focusedId;
}

/** Custom properties the stylesheet lays out from (table.css). The core sets these only; it never sets a layout style. */
export const ROW_VAR = "--jul-row";
export const ROW_HEIGHT_VAR = "--jul-row-height";
export const COL_VAR = "--jul-col";
export const COLSPAN_VAR = "--jul-colspan";
export const ROWSPAN_VAR = "--jul-rowspan";
export const TRACKS_VAR = "--jul-tracks";
export function sameNumbers(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
interface ColumnInfo {
  /** Grid column (0-based) of every anchor cell. */
  colOf: Map<string, number>;
  /** Column widths (px), null = automatic. */
  widths: (number | null)[];
  /** One grid track per column for the table's grid (px or auto), e.g. "88px auto". */
  tracks: string;
  /** Flat [row, col, colspan, rowspan] per anchor (grid order), then the widths (-1 = automatic). A change re-walks the table. */
  placement: number[];
}
const columnCache = new WeakMap<Map<string, BlockRecord>, Map<string, ColumnInfo>>();

/** Grid column of every anchor cell in `tableId`, each column's width (px) by the column width rule (model/column-width.ts), and the grid's track list. */
export function columnInfo(store: Store, registry: Registry, tableId: string): ColumnInfo {
  let perTable = columnCache.get(store.records);
  if (!perTable) columnCache.set(store.records, (perTable = new Map()));
  const hit = perTable.get(tableId);
  if (hit) return hit;
  const grid = tableGrid(store, registry, tableId);
  const colOf = new Map<string, number>();
  const placement: number[] = [];
  grid.forEach((row, r) => row.forEach((g, c) => {
    if (!g?.isAnchor) return;
    colOf.set(g.cellId, c);
    placement.push(r, c, g.colspan, g.rowspan);
  }));
  const widths = columnWidths(grid);
  for (const w of widths) placement.push(w ?? -1);
  const info: ColumnInfo = { colOf, widths, tracks: widths.map((w) => (w === null ? "auto" : `${w}px`)).join(" "), placement };
  perTable.set(tableId, info);
  return info;
}

const WRAPPER_ATTR_NAME = /^(?:role|(?:data|aria)-[a-z0-9-]+)$/;

/** The wrapper attributes a block's props produce: BlockSpec.wrapperAttrs plus the core block-style
 * props (textAlign, textColor, backgroundColor). DOM-free, shared with the read-only view. */
export function blockWrapperAttrs(spec: ReturnType<Registry["blocks"]["get"]>, props: Record<string, unknown>, block: () => Block): Record<string, string> {
  const next: Record<string, string> = {};
  const align = props.textAlign;
  if (typeof align === "string" && align !== "left") next[TEXT_ALIGN_ATTR] = align;
  if (typeof props.textColor === "string" && props.textColor !== "default") next[BLOCK_COLOR_ATTR] = props.textColor;
  if (typeof props.backgroundColor === "string" && props.backgroundColor !== "default") next[BLOCK_BG_ATTR] = props.backgroundColor;
  if (spec?.wrapperAttrs) {
    let custom: Record<string, string | undefined>;
    try {
      custom = spec.wrapperAttrs(block());
    } catch {
      custom = {}; // a plugin bug must not break rendering
    }
    for (const [name, value] of Object.entries(custom)) {
      if (value === undefined || !WRAPPER_ATTR_NAME.test(name) || RESERVED_WRAPPER_ATTRS.has(name)) continue;
      next[name] = String(value);
    }
  }
  return next;
}

/** Writes blockWrapperAttrs onto the wrapper. Attribute-only: the MutationObserver watches childList and
 * characterData, so this never triggers a structural revert. A no-op write is skipped. */
export function syncWrapperAttrs(els: BlockEls, spec: ReturnType<Registry["blocks"]["get"]>, store: Store, id: string, props: Record<string, unknown>): void {
  const next = blockWrapperAttrs(spec, props, () => recordToBlock(store, id));
  const prev = els.wrapperAttrNames;
  if (prev) for (const name of prev) if (!(name in next)) els.wrapper.removeAttribute(name);
  for (const [name, value] of Object.entries(next)) if (els.wrapper.getAttribute(name) !== value) els.wrapper.setAttribute(name, value);
  els.wrapperAttrNames = Object.keys(next).length ? new Set(Object.keys(next)) : undefined;
}

export function isVoidSpec(spec: ReturnType<Registry["blocks"]["get"]>): boolean {
  // An unknown type (not in the registry at all) also renders as an opaque
  // void placeholder -- isVoidBlockSpec (model/schema.ts, shared with
  // @jul-editor/react's DiffView) only covers a KNOWN spec's own
  // content/children shape, so that case is OR'd in here on top.
  return !spec || isVoidBlockSpec(spec);
}
