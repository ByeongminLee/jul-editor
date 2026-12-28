// "Go to heading": shared by the TOC block and the sidebar. Expands any collapsed toggle that hides
// the heading, puts the caret at the heading start (editing) and scrolls it into view. Hosts that
// want different behavior (router hash, analytics) pass `onNavigate` to the views instead.
import type { Editor } from "@jul-editor/core";
import { collapsedToggleAncestors, setToggleOpen } from "../toggle/block.js";

/** Indexes the first wrapper for each block ID, excluding nested views in an editor. */
export function indexBlockElements(root: ParentNode): Map<string, HTMLElement> {
  const blocks = new Map<string, HTMLElement>();
  const scope = "[data-jul-editor-view],[data-jul-editor-root]";
  const scoped = root instanceof Element && root.matches(scope);
  for (const el of root.querySelectorAll<HTMLElement>("[data-jul-editor-block]")) {
    const id = el.getAttribute("data-id");
    if (id !== null && !blocks.has(id) && (!scoped || el.closest(scope) === root)) blocks.set(id, el);
  }
  return blocks;
}

/** The rendered wrapper of block `id` under `root`, matched on the data-id attribute. */
export function findBlockEl(root: ParentNode, id: string): HTMLElement | null {
  return indexBlockElements(root).get(id) ?? null;
}

export interface NavigateOptions {
  scroll?: boolean;
  behavior?: ScrollBehavior;
}

export function navigateToHeading(editor: Editor, id: string, opts: NavigateOptions = {}): void {
  for (const toggleId of collapsedToggleAncestors(editor, id)) setToggleOpen(editor, toggleId, true);
  const caret = { blockId: id, offset: 0 };
  if (editor.getState().store.records.has(id)) editor.update((tx) => tx.setSelection({ type: "text", anchor: caret, focus: caret }));
  if (opts.scroll === false) return;
  // Wait a frame so a just-expanded toggle has been laid out before measuring.
  const run = () => findBlockEl(editor.getRoot(), id)?.scrollIntoView?.({ behavior: opts.behavior ?? "smooth", block: "start" });
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
  else run();
}

/** Read-only variant (no editor): scrolls the heading wrapper inside `root` into view. */
export function scrollToHeading(root: ParentNode, id: string, behavior: ScrollBehavior = "smooth"): void {
  const heading = findBlockEl(root, id);
  if (!heading) return;
  let expanded = false;
  for (let el = heading.parentElement; el && el !== root; el = el.parentElement) {
    if (!el.matches('[data-jul-editor-open="false"]')) continue;
    const button = el.querySelector<HTMLButtonElement>(':scope > [data-toggle-chevron], :scope > [data-jul-editor-decoration] [data-toggle-chevron]');
    if (button) {
      button.click();
      expanded = true;
    }
  }
  const scroll = () => heading.scrollIntoView?.({ behavior, block: "start" });
  if (expanded && typeof requestAnimationFrame === "function") requestAnimationFrame(scroll);
  else scroll();
}
