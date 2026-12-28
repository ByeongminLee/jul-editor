import { newId } from "../../model/id.js";
import type { Store } from "../../store/types.js";
import { DEPTH_ATTR, INDEX_ATTR, TYPE_ATTR } from "../dom.js";
import { renderBlock } from "./render-block.js";
import type { ViewRenderCtx } from "./types.js";

/** Reconciles `container`'s DOM children to match `ids` in order, reusing
 * each block's persistent wrapper element (created or moved, never recreated).
 * `data-jul-editor-depth` and (for orderedListItem runs) `data-jul-editor-index` are
 * patched as plain attributes every pass -- never a reason to rebuild/recreate
 * a sibling's DOM. */
export function renderChildren(container: HTMLElement, ids: string[], store: Store, ctx: ViewRenderCtx, seen: Set<string>, depth = 0): void {
  let olIndex = 0;
  let previous: Element | null = null;
  for (let index = 0; index < ids.length; index++) {
    const id = ids[index]!;
    const rec = store.records.get(id)!;
    olIndex = rec.type === "orderedListItem" ? olIndex + 1 : 0;
    const els = renderBlock(id, store, ctx, seen, depth);
    els.wrapper.setAttribute(DEPTH_ATTR, String(depth));
    if (rec.type === "orderedListItem") els.wrapper.setAttribute(INDEX_ATTR, String(olIndex));
    else els.wrapper.removeAttribute(INDEX_ATTR);
    const current: Element | null = previous ? previous.nextElementSibling : container.firstElementChild;
    if (current !== els.wrapper) container.insertBefore(els.wrapper, current);
    previous = els.wrapper;
  }
  let extra = previous ? previous.nextElementSibling : container.firstElementChild;
  while (extra) {
    const next = extra.nextElementSibling;
    extra.remove();
    extra = next;
  }
  const isList = (type: string | undefined) => type === "bulletListItem" || type === "orderedListItem" || type === "todoListItem";
  for (let start = 0; start < ids.length;) {
    const type = store.records.get(ids[start]!)?.type;
    if (!isList(type)) { start++; continue; }
    let end = start + 1;
    while (end < ids.length && store.records.get(ids[end]!)?.type === type) end++;
    ctx.listIdPrefix ??= newId();
    const group = ids.slice(start, end).map((id) => ctx.blockEls.get(id)!);
    for (let i = 0; i < group.length; i++) {
      const item = group[i]!;
      item.listDomId ??= `jul-list-${ctx.listIdPrefix}-${newId()}`;
      if (item.wrapper.id !== item.listDomId) item.wrapper.id = item.listDomId;
      const role = i === 0 ? "list" : "listitem";
      if (item.wrapper.getAttribute("role") !== role) item.wrapper.setAttribute("role", role);
      if (i === 0) item.content?.setAttribute("role", "listitem");
      else item.content?.removeAttribute("role");
      const owns = i === 0 ? group.slice(1).map((sibling) => sibling.listDomId ??= `jul-list-${ctx.listIdPrefix}-${newId()}`).join(" ") : "";
      if (owns) { if (item.wrapper.getAttribute("aria-owns") !== owns) item.wrapper.setAttribute("aria-owns", owns); }
      else item.wrapper.removeAttribute("aria-owns");
    }
    start = end;
  }
}

export function renderAll(root: HTMLElement, store: Store, ctx: ViewRenderCtx): void {
  const seen = new Set<string>();
  renderChildren(root, store.rootIds, store, ctx, seen, 0);
  // deleting the CURRENT entry mid-iteration is well-defined for a Map
  // iterator (ECMA-262 spec: already-visited/current entries are never
  // revisited) -- no need to spread the whole map into an array first just
  // to iterate it safely.
  for (const [id, els] of ctx.blockEls) {
    if (!seen.has(id)) {
      els.voidDestroy?.();
      els.decorationDestroy?.();
      els.wrapper.remove();
      ctx.blockEls.delete(id);
    }
  }
  ctx.lastRootIds = store.rootIds;
}

/** Partial, commit-driven render: visits only `changedIds` --
 * exactly what store/store.ts's commitPatch returns, the touched block(s)
 * plus their full ancestor chain -- instead of walking the whole document on
 * every keystroke (the old `renderAll` on every commit). A structurally
 * changed parent (its own childIds array got a new reference: insert/
 * remove/move) gets its full child list reflowed via the ordinary
 * `renderChildren` -- order/depth/(ordered-list) index attrs, same as
 * before -- but an unaffected sibling's own subtree is never walked at all,
 * since `renderBlock`'s children branch (above) now skips recursing into an
 * unchanged childIds reference whenever `ctx.partial` is set.
 *
 * Root-level structural changes (insert/remove/move of a top-level block)
 * have no block id of their own to carry a "did this change" flag, so
 * they're detected via `ctx.lastRootIds` instead, exactly mirroring
 * `BlockEls.lastChildIds` for every other parent.
 *
 * An id present in `changedIds` but no longer in `store.records` was
 * deleted this commit (commitPatch adds every removed id too) -- its
 * wrapper (and any void renderer) is torn down directly; a still-live
 * sibling list's own length/order was already fixed by whichever parent's
 * structural reflow ran above. */
export function renderChanged(root: HTMLElement, store: Store, ctx: ViewRenderCtx, changedIds: ReadonlySet<string>): void {
  ctx.partial = true;
  const seen = new Set<string>(); // scoped to this pass only; renderAll owns the real prune-by-`seen` sweep
  if (ctx.lastRootIds !== store.rootIds) {
    renderChildren(root, store.rootIds, store, ctx, seen, 0);
    ctx.lastRootIds = store.rootIds;
  }
  for (const id of changedIds) {
    if (!store.records.has(id)) continue; // deleted -- handled by the sweep below
    const els = ctx.blockEls.get(id);
    if (!els) continue; // brand-new id: built by an ancestor's structural reflow (root, above, or another changedIds entry this same pass)
    const depth = Number(els.wrapper.getAttribute(DEPTH_ATTR) ?? "0");
    // a sibling list's own data-jul-editor-index (orderedListItem numbering)
    // is only assigned by renderChildren's own walk -- a plain renderBlock
    // never touches it. A block whose type just entered/left
    // "orderedListItem" (read off the wrapper's OWN attr, still last pass's
    // value at this point -- same trick as `depth` above) changes every
    // FOLLOWING sibling's number, not just its own, so reflow the whole
    // sibling list here instead of only re-rendering this one block.
    const prevType = els.wrapper.getAttribute(TYPE_ATTR);
    const rec = store.records.get(id)!;
    const isListType = (type: string) => type === "orderedListItem" || type === "bulletListItem" || type === "todoListItem";
    const listTransition = prevType !== null && prevType !== rec.type && (isListType(prevType) || isListType(rec.type));
    if (listTransition) {
      const parentId = rec.parentId;
      const siblingIds = parentId === null ? store.rootIds : (store.records.get(parentId)?.childIds ?? []);
      const container = parentId === null ? root : ctx.blockEls.get(parentId)?.children;
      if (container) {
        renderChildren(container, siblingIds, store, ctx, seen, depth);
        continue;
      }
    }
    renderBlock(id, store, ctx, seen, depth);
  }
  for (const id of changedIds) {
    if (store.records.has(id)) continue;
    const els = ctx.blockEls.get(id);
    if (!els) continue;
    els.voidDestroy?.();
    els.decorationDestroy?.();
    els.wrapper.remove();
    ctx.blockEls.delete(id);
  }
  ctx.partial = false;
}
