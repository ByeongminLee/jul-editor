import type { ChangeDecision } from "../apply-decisions.js";
import type { EditorSuggestionLabels } from "./labels-css.js";
import type { SuggestionState } from "./state.js";

export interface ControlCtx {
  root: HTMLElement;
  doc0: Document;
  state: SuggestionState;
  labels: EditorSuggestionLabels;
  showControls: boolean;
  decide(kind: ChangeDecision, ids: readonly string[]): void;
}

// The floating Accept/Reject control: shown over the active change, hidden on Escape or when the
// change is gone. Lives outside the contenteditable, so it never touches the model or the selection.
export function createControl(ctx: ControlCtx) {
  const { root, doc0, state, labels, showControls, decide } = ctx;
  const ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ICON_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  const elementsOf = (id: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(`[data-change="${CSS.escape(id)}"]`)];

  const hideControl = (): void => {
    clearTimeout(state.hideTimer);
    if (state.ctlEl) state.ctlEl.hidden = true;
    for (const el of root.querySelectorAll("[data-active]")) el.removeAttribute("data-active");
    state.activeId = null;
  };

  const placeControl = (): void => {
    const ctlEl = state.ctlEl;
    if (!ctlEl || !state.activeId) return;
    const els = elementsOf(state.activeId);
    if (els.length === 0) return hideControl();
    let top = Infinity;
    let right = -Infinity;
    let left = Infinity;
    let bottom = -Infinity;
    for (const el of els) {
      const rects = el.getClientRects();
      for (const r of rects.length ? [...rects] : [el.getBoundingClientRect()]) {
        top = Math.min(top, r.top);
        bottom = Math.max(bottom, r.bottom);
        left = Math.min(left, r.left);
        right = Math.max(right, r.right);
      }
    }
    const w = ctlEl.offsetWidth || 56;
    const h = ctlEl.offsetHeight || 28;
    const view = doc0.defaultView ?? window;
    let y = top - h - 4;
    if (y < 4) y = bottom + 4; // no room above: below the change
    const x = Math.max(4, Math.min(right - w, view.innerWidth - w - 4, Math.max(left, right - w)));
    ctlEl.style.top = `${Math.round(y)}px`;
    ctlEl.style.left = `${Math.round(x)}px`;
  };

  const showControl = (id: string): void => {
    const ctlEl = state.ctlEl;
    if (!showControls || !ctlEl) return;
    const change = state.diff.changeById.get(id);
    if (!change) return hideControl();
    clearTimeout(state.hideTimer);
    if (state.activeId !== id) {
      for (const el of root.querySelectorAll("[data-active]")) el.removeAttribute("data-active");
      for (const el of elementsOf(id)) if (!el.hasAttribute("data-jul-editor-suggest-anchor")) el.setAttribute("data-active", "");
      state.activeId = id;
      ctlEl.setAttribute("data-for", id);
      ctlEl.setAttribute("data-kind", change.kind);
      ctlEl.setAttribute("aria-label", `${labels.toolbar}: ${change.summary}`);
      for (const action of ["accept", "reject"] as const) {
        const b = ctlEl.querySelector<HTMLElement>(`[data-action=${action}]`)!;
        b.setAttribute("aria-label", `${labels[action]}: ${change.summary}`);
        b.title = labels[action];
      }
      if (change.attribution?.color) ctlEl.style.setProperty("--jul-editor-diff-author", change.attribution.color);
      else ctlEl.style.removeProperty("--jul-editor-diff-author");
    }
    ctlEl.hidden = false;
    placeControl();
  };

  const changeAt = (node: Node | null): string | null => {
    const el = node instanceof Element ? node : (node?.parentElement ?? null);
    if (!el || !root.contains(el)) return null;
    const hit = el.closest<HTMLElement>("[data-change]");
    if (hit && root.contains(hit)) return hit.getAttribute("data-change");
    const block = el.closest<HTMLElement>("[data-id]");
    return block ? (state.blockChange.get(block.getAttribute("data-id")!) ?? null) : null;
  };
  const caretChange = (): string | null => {
    const sel = doc0.getSelection();
    return sel && sel.rangeCount ? changeAt(sel.focusNode) : null;
  };

  const scheduleHide = (): void => {
    clearTimeout(state.hideTimer);
    state.hideTimer = setTimeout(() => {
      const caret = caretChange();
      if (caret && root.contains(doc0.activeElement)) showControl(caret);
      else hideControl();
    }, 160);
  };
  const onOver = (e: Event): void => {
    const id = changeAt(e.target as Node);
    if (id) showControl(id);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && state.activeId) return hideControl();
    if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return;
    const id = caretChange();
    if (!id) return;
    if (e.code === "KeyA") (e.preventDefault(), decide("accept", [id]));
    else if (e.code === "KeyR") (e.preventDefault(), decide("reject", [id]));
  };
  const onSelection = (): void => {
    const id = caretChange();
    if (id) showControl(id);
    else if (state.activeId && !state.ctlEl?.matches(":hover")) scheduleHide();
  };
  const onScroll = (): void => placeControl();

  /** Builds the toolbar element and wires its listeners (no-op when controls are off). */
  function attach(): void {
    if (!showControls) return;
    const ctlEl = doc0.createElement("div");
    state.ctlEl = ctlEl;
    ctlEl.setAttribute("data-jul-editor-suggest-control", "");
    ctlEl.setAttribute("role", "toolbar");
    ctlEl.hidden = true;
    for (const action of ["accept", "reject"] as const) {
      const b = doc0.createElement("button");
      b.type = "button";
      b.setAttribute("data-action", action);
      b.innerHTML = action === "accept" ? ICON_CHECK : ICON_X;
      b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the caret where it is
      b.addEventListener("click", (e) => {
        e.preventDefault();
        const id = state.activeId;
        if (!id) return;
        hideControl();
        decide(action, [id]);
      });
      ctlEl.appendChild(b);
    }
    ctlEl.addEventListener("mouseenter", () => clearTimeout(state.hideTimer));
    ctlEl.addEventListener("mouseleave", scheduleHide);
    ctlEl.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        hideControl();
        root.focus();
      }
    });
    doc0.body.appendChild(ctlEl);
    root.addEventListener("mouseover", onOver);
    root.addEventListener("mouseleave", scheduleHide);
    root.addEventListener("keydown", onKey);
    doc0.addEventListener("scroll", onScroll, true);
    (doc0.defaultView ?? window).addEventListener("resize", onScroll);
  }

  /** Removes the toolbar and its listeners. */
  function detach(): void {
    clearTimeout(state.hideTimer);
    const ctlEl = state.ctlEl;
    if (ctlEl) {
      root.removeEventListener("mouseover", onOver);
      root.removeEventListener("mouseleave", scheduleHide);
      root.removeEventListener("keydown", onKey);
      doc0.removeEventListener("scroll", onScroll, true);
      (doc0.defaultView ?? window).removeEventListener("resize", onScroll);
      ctlEl.remove();
      state.ctlEl = null;
    }
  }

  return { showControl, hideControl, onSelection, attach, detach };
}
