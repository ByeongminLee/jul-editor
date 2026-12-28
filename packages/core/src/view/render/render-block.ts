import { getProp } from "../../model/canonical.js";
import { contentLength, recordToBlock, siblingsOf } from "../../store/store.js";
import type { Store } from "../../store/types.js";
import { ensureDecoration, teardownDecoration } from "../decorations.js";
import { BLOCK_ATTR, CHILDREN_ATTR, COLSPAN_ATTR, CONTENT_ATTR, DEPTH_ATTR, EMPTY_ATTR, FIRST_COLUMN_CELL_ATTR, HEADER_ROW_ATTR, ID_ATTR, LEVEL_ATTR, PLACEHOLDER_TEXT_ATTR, ROW_NUMBERS_ATTR, ROW_NUMBER_ATTR, ROWSPAN_ATTR, STICKY_FIRST_COLUMN_ATTR, STICKY_HEADER_ATTR, TYPE_ATTR, VOID_ATTR } from "../dom.js";
import { applyDecorations } from "../inline-decorations.js";
import { patchContent } from "./content-patch.js";
import { renderChildren } from "./render-tree.js";
import type { BlockEls, ViewRenderCtx } from "./types.js";
import { rowHeightOf } from "../../model/column-width.js";
import { COLSPAN_VAR, COL_VAR, ROWSPAN_VAR, ROW_HEIGHT_VAR, ROW_VAR, TRACKS_VAR, columnInfo, isVoidSpec, sameNumbers, syncWrapperAttrs } from "./wrapper-attrs.js";

export function renderBlock(id: string, store: Store, ctx: ViewRenderCtx, seen: Set<string>, depth = 0): BlockEls {
  seen.add(id);
  const rec = store.records.get(id)!;
  const spec = ctx.registry.blocks.get(rec.type);
  let els = ctx.blockEls.get(id);
  if (!els) {
    const wrapper = document.createElement("div");
    wrapper.setAttribute(BLOCK_ATTR, "");
    els = { wrapper };
    ctx.blockEls.set(id, els);
  }
  // renderChildren (the caller) only sets DEPTH_ATTR to this pass's
  // `depth` AFTER renderBlock returns -- so whatever's on the wrapper right
  // now is still last pass's depth. A mismatch means this block itself moved
  // to a different depth (e.g. it got indented); its own childIds array
  // reference is untouched by that move, so the ordinary `lastChildIds`
  // partial-recursion gate below would otherwise skip walking its
  // descendants and leave their data-jul-editor-depth stale.
  const prevDepthAttr = els.wrapper.getAttribute(DEPTH_ATTR);
  const depthChanged = prevDepthAttr !== null && Number(prevDepthAttr) !== depth;
  els.wrapper.setAttribute(ID_ATTR, id);
  els.wrapper.setAttribute(TYPE_ATTR, rec.type);
  if (rec.type === "heading") {
    const level = String(getProp<number>({ id, type: rec.type, props: rec.props }, "level", ctx.registry) ?? 1);
    if (els.wrapper.getAttribute(LEVEL_ATTR) !== level) els.wrapper.setAttribute(LEVEL_ATTR, level);
  } else if (els.wrapper.hasAttribute(LEVEL_ATTR)) {
    els.wrapper.removeAttribute(LEVEL_ATTR);
  }

  // a merged tableCell's own colspan/rowspan (>= 2 -- omitted
  // otherwise, same convention as every other attr-only-when-non-default
  // attribute here). A host's CSS lays these out (see the README recipe);
  // this file never sets a layout style of its own (rootStyle.ts is the one
  // allowlisted exception, and this isn't it).
  if (rec.type === "tableCell") {
    const colspan = getProp<number>({ id: rec.id, type: rec.type, props: rec.props }, "colspan", ctx.registry) ?? 1;
    const rowspan = getProp<number>({ id: rec.id, type: rec.type, props: rec.props }, "rowspan", ctx.registry) ?? 1;
    if (colspan > 1) els.wrapper.setAttribute(COLSPAN_ATTR, String(colspan));
    else els.wrapper.removeAttribute(COLSPAN_ATTR);
    if (rowspan > 1) els.wrapper.setAttribute(ROWSPAN_ATTR, String(rowspan));
    else els.wrapper.removeAttribute(ROWSPAN_ATTR);
    // Grid placement: custom properties only (the stylesheet lays the cell out, see table.css).
    // The row position is on the row element and inherited here, so inserting a row rewrites rows only.
    const tableId = store.records.get(rec.parentId ?? "")?.parentId ?? null;
    const col = tableId ? columnInfo(store, ctx.registry, tableId).colOf.get(id) ?? 0 : 0;
    els.wrapper.style.setProperty(COL_VAR, String(col + 1));
    els.wrapper.style.setProperty(COLSPAN_VAR, String(colspan));
    els.wrapper.style.setProperty(ROWSPAN_VAR, String(rowspan));
    if (col === 0) els.wrapper.setAttribute(FIRST_COLUMN_CELL_ATTR, "");
    else els.wrapper.removeAttribute(FIRST_COLUMN_CELL_ATTR);
  }

  // Table display flags and row numbers (see view/dom.ts). A row's number is
  // recomputed from its index on every render that reaches it, so insert, move,
  // delete and sort need no stored numbers. The header row never gets one.
  let rowIndex = -1;
  if (rec.type === "table") {
    els.wrapper.style.setProperty(TRACKS_VAR, columnInfo(store, ctx.registry, id).tracks);
    const flag = (key: string, attr: string) => {
      const on = getProp<boolean>({ id, type: rec.type, props: rec.props }, key, ctx.registry) === true;
      if (on) els.wrapper.setAttribute(attr, "");
      else els.wrapper.removeAttribute(attr);
    };
    flag("rowNumbers", ROW_NUMBERS_ATTR);
    flag("stickyHeader", STICKY_HEADER_ATTR);
    flag("stickyFirstColumn", STICKY_FIRST_COLUMN_ATTR);
  } else if (rec.type === "tableRow") {
    const { parentId: tableId, index } = siblingsOf(store, id);
    rowIndex = index;
    els.wrapper.style.setProperty(ROW_VAR, String(index + 1));
    const height = rowHeightOf(rec.props);
    if (height === undefined) els.wrapper.style.removeProperty(ROW_HEIGHT_VAR);
    else els.wrapper.style.setProperty(ROW_HEIGHT_VAR, `${height}px`);
    const tableRec = tableId ? store.records.get(tableId) : undefined;
    const hasHeader = !!tableRec && tableRec.type === "table" && (getProp<boolean>({ id: tableRec.id, type: tableRec.type, props: tableRec.props }, "headerRow", ctx.registry) ?? true);
    els.wrapper.toggleAttribute(HEADER_ROW_ATTR, hasHeader && index === 0);
    if (index >= 0 && !(hasHeader && index === 0)) els.wrapper.setAttribute(ROW_NUMBER_ATTR, String(hasHeader ? index : index + 1));
    else els.wrapper.removeAttribute(ROW_NUMBER_ATTR);
  }

  syncWrapperAttrs(els, spec, store, id, rec.props);
  const isListItem = rec.type === "bulletListItem" || rec.type === "orderedListItem" || rec.type === "todoListItem";
  const row = rec.type === "tableCell" && rec.parentId ? store.records.get(rec.parentId) : undefined;
  const table = row?.parentId ? store.records.get(row.parentId) : undefined;
  const isHeader = !!table && table.type === "table" && table.childIds[0] === row?.id && (getProp<boolean>({ id: table.id, type: table.type, props: table.props }, "headerRow", ctx.registry) ?? true);
  const role = rec.type === "heading" ? "heading" : isListItem ? "listitem"
    : rec.type === "table" ? "table" : rec.type === "tableRow" ? "row" : rec.type === "tableCell" ? (isHeader ? "columnheader" : "cell") : null;
  if (!isListItem) {
    if (ctx.listIdPrefix && els.wrapper.id.startsWith(`jul-list-${ctx.listIdPrefix}-`)) els.wrapper.removeAttribute("id");
    if (!els.wrapperAttrNames?.has("aria-owns")) els.wrapper.removeAttribute("aria-owns");
    els.content?.removeAttribute("role");
  }
  const semanticAttr = (name: string, value: string | null): void => {
    if (els!.wrapperAttrNames?.has(name) || els!.wrapper.getAttribute(name) === value) return;
    if (value === null) els!.wrapper.removeAttribute(name);
    else els!.wrapper.setAttribute(name, value);
  };
  if (!(role === "listitem" && els.wrapper.getAttribute("role") === "list")) semanticAttr("role", role);
  semanticAttr("aria-level", rec.type === "heading" ? els.wrapper.getAttribute(LEVEL_ATTR) ?? "1" : null);
  semanticAttr("aria-colspan", rec.type === "tableCell" ? els.wrapper.getAttribute(COLSPAN_ATTR) : null);
  semanticAttr("aria-rowspan", rec.type === "tableCell" ? els.wrapper.getAttribute(ROWSPAN_ATTR) : null);
  semanticAttr("aria-rowindex", rec.type === "tableRow" && rowIndex >= 0 ? String(rowIndex + 1) : null);

  if (isVoidSpec(spec)) {
    // this block used to be a text/container block (its type just
    // flipped, e.g. a "---" input rule turning a paragraph into a divider) --
    // tear down the stale content/children containers a text block leaves
    // behind, or a click into that stale content div would go on storing
    // typed text on a block whose schema has nowhere to render it.
    if (els.content) {
      els.content.remove();
      els.content = undefined;
      els.lastContent = undefined;
      els.runNodes = undefined;
      els.decoDOM = false;
      els.decoApplied = undefined;
    }
    if (els.children) {
      els.children.remove();
      els.children = undefined;
      els.lastChildIds = undefined;
    }
    teardownDecoration(els);
    // a void has no empty/non-empty TEXT state of its own -- an empty
    // paragraph converted to e.g. a divider must drop the stale attribute
    // its old content div left on the wrapper (this branch returns before
    // the ordinary EMPTY_ATTR toggle below ever runs again).
    els.wrapper.removeAttribute(EMPTY_ATTR);
    if (!els.voidEl) {
      const voidEl = document.createElement("div");
      voidEl.setAttribute(VOID_ATTR, "");
      voidEl.setAttribute("contenteditable", "false");
      els.wrapper.appendChild(voidEl);
      els.voidEl = voidEl;
      els.voidDestroy = ctx.renderVoid?.(recordToBlock(store, id), voidEl) ?? undefined;
    }
    return els; // renderVoid owns everything inside voidEl from here on
  }

  // the reverse transition -- this block used to be void (its own
  // persistent voidEl/voidDestroy from a previous render) but its type just
  // flipped to a text/container block (e.g. undo of the "---" conversion
  // above). Tear the void container down before building the content/children
  // containers below, so undo never leaves a stale [data-jul-editor-void] sitting
  // inside the restored block.
  if (els.voidEl) {
    els.voidDestroy?.();
    els.voidEl.remove();
    els.voidEl = undefined;
    els.voidDestroy = undefined;
  }

  if (spec!.content === "inline" || spec!.content === "code") {
    if (!els.content) {
      const content = document.createElement("div");
      content.setAttribute(CONTENT_ATTR, "");
      els.wrapper.appendChild(content);
      els.content = content;
    }
    const composing = ctx.isComposing(id);
    const inlines = rec.content ?? [];
    const decos = ctx.decorations?.forBlock(id);
    const decoDirty = !composing && els.decoApplied !== decos;
    const contentChanged = els.lastContent !== inlines || !!ctx.forceIds?.has(id);
    // A decorated content div is never patched in place (its text nodes are split, `runNodes` would
    // point at fragments): rebuild the pristine DOM from the model first, then re-apply.
    const rebuild = !composing && !!els.decoDOM && (decoDirty || contentChanged);
    patchContent(els, inlines, composing, rebuild || ctx.forceIds?.has(id));
    if (rebuild) els.decoDOM = false;
    if (decos && !composing && (decoDirty || (contentChanged && !els.decoDOM))) {
      applyDecorations(els.content!, inlines, decos);
      els.decoDOM = true;
    }
    if (!composing) els.decoApplied = decos;
    // EMPTY_ATTR only toggles on an actual empty<->non-empty
    // transition (guarded by the current attribute presence) -- an ordinary
    // keystroke in an already non-empty block never touches this attribute,
    // keeping the perf MutationObserver-scope budget untouched.
    const isEmpty = contentLength(rec.content) === 0;
    if (isEmpty !== els.wrapper.hasAttribute(EMPTY_ATTR)) {
      if (isEmpty) els.wrapper.setAttribute(EMPTY_ATTR, "");
      else els.wrapper.removeAttribute(EMPTY_ATTR);
    }
    if (ctx.placeholder) {
      const text = typeof ctx.placeholder === "function" ? ctx.placeholder(recordToBlock(store, id)) : ctx.placeholder;
      if (els.content!.getAttribute(PLACEHOLDER_TEXT_ATTR) !== text) els.content!.setAttribute(PLACEHOLDER_TEXT_ATTR, text);
    }
  } else if (els.content) {
    els.content.remove();
    els.content = undefined;
    els.lastContent = undefined;
    els.decoDOM = false;
    els.decoApplied = undefined;
  }

  // A non-void block can have editable content, children, or both. Give any
  // decorated one a renderer slot; the void path above owns its full subtree.
  if (spec!.decorated) ensureDecoration(els, recordToBlock(store, id), ctx.renderVoid);
  else if (els.decorationEl) teardownDecoration(els);

  if (spec!.children !== "none") {
    if (!els.children) {
      const childrenEl = document.createElement("div");
      childrenEl.setAttribute(CHILDREN_ATTR, "");
      els.wrapper.appendChild(childrenEl);
      els.children = childrenEl;
    }
    // during a partial (changedIds-driven) render, an unchanged
    // childIds reference means this commit didn't touch this block's own
    // child list at all -- skip the walk instead of re-visiting every
    // descendant. A full renderAll (ctx.partial unset) always recurses,
    // identical to the previous behavior.
    const headerRow = rec.type === "table"
      && (getProp<boolean>({ id, type: rec.type, props: rec.props }, "headerRow", ctx.registry) ?? true)
      ? rec.childIds[0] ?? null
      : null;
    const headerChanged = els.lastTableHeaderRow !== undefined && headerRow !== els.lastTableHeaderRow;
    els.lastTableHeaderRow = headerRow;
    const placement = rec.type === "table" ? columnInfo(store, ctx.registry, id).placement : undefined;
    const colsChanged = placement !== undefined && els.lastPlacement !== undefined && !sameNumbers(placement, els.lastPlacement);
    els.lastPlacement = placement;
    if (!ctx.partial || els.lastChildIds !== rec.childIds || depthChanged || headerChanged || colsChanged) {
      const partial = ctx.partial;
      if (headerChanged || colsChanged) ctx.partial = false;
      renderChildren(els.children, rec.childIds, store, ctx, seen, depth + 1);
      ctx.partial = partial;
      els.lastChildIds = rec.childIds;
    }
  } else if (els.children) {
    els.children.remove();
    els.children = undefined;
    els.lastChildIds = undefined;
  }
  return els;
}
