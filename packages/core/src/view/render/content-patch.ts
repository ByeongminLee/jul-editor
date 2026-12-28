import { isText } from "../../model/canonical.js";
import type { Block, Inline, MentionInline } from "../../model/types.js";
import { WIDGET_ATTR } from "../dom.js";
import { buildContentDOM, plainTextOf, renderMentionNode, runKey } from "../inline-dom.js";
import type { BlockEls } from "./types.js";

function domPlainText(content: HTMLElement): string {
  let out = "";
  function walk(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.nodeValue ?? "";
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      if (el.tagName === "BR" || el.hasAttribute(WIDGET_ATTR)) return; // placeholder / trailing-newline marker / decoration widget
      for (const c of Array.from(el.childNodes)) walk(c);
    }
  }
  for (const c of Array.from(content.childNodes)) walk(c);
  return out;
}

function rebuildContent(els: BlockEls, inlines: NonNullable<Block["content"]>): void {
  const content = els.content!;
  while (content.firstChild) content.removeChild(content.firstChild);
  const built = buildContentDOM(inlines);
  for (const n of built.nodes) content.appendChild(n);
  els.runNodes = built.runNodes;
}

interface RunGroup {
  key: string;
  start: number;
  end: number; // exclusive
}

/** Consecutive inline entries sharing the same `runKey` (in practice: a run
 * of adjacent plain-text or equally-marked text entries -- `runKey` doesn't
 * encode a text run's own string, only its marks) collapse into one group.
 * `reconcileRunGroups` matches old/new GROUPS instead of old/new
 * INDIVIDUAL entries, so a merge/split entirely within one group (the common
 * "adjacent unmerged plain-text runs" case) never has to
 * touch anything outside that group. */
function groupRuns(inlines: readonly Inline[]): RunGroup[] {
  const groups: RunGroup[] = [];
  for (let i = 0; i < inlines.length; i++) {
    const key = runKey(inlines[i]!);
    const prev = groups[groups.length - 1];
    if (prev && prev.key === key && key.startsWith("t:")) prev.end = i + 1;
    else groups.push({ key, start: i, end: i + 1 });
  }
  return groups;
}

/** Minimal-reconciliation fallback for when `sameShape` fails only because
 * the RUN COUNT changed (e.g. several adjacent plain-text
 * runs coalescing on a block's first edit) -- reuses each group's own first
 * DOM node (patching its text to the whole group's concatenated content,
 * dropping any now-extra old nodes the group used to span) instead of
 * rebuilding the block's entire content div, so an untouched MARKED run
 * elsewhere never loses its node identity. Bails out (returns false, caller
 * falls through to a full rebuild) the moment old/new groups don't line up
 * key-for-key -- a genuine insert/delete/reorder of a non-text run, which
 * this simple positional walk doesn't attempt to diff further. */
function reconcileRunGroups(els: BlockEls, oldInlines: NonNullable<Block["content"]>, inlines: NonNullable<Block["content"]>): boolean {
  const oldNodes = els.runNodes;
  if (!oldNodes) return false;
  const oldGroups = groupRuns(oldInlines);
  const newGroups = groupRuns(inlines);
  if (oldGroups.length !== newGroups.length) return false;

  const newRunNodes: (Text | HTMLElement)[] = new Array(inlines.length);
  for (let g = 0; g < oldGroups.length; g++) {
    const og = oldGroups[g]!;
    const ng = newGroups[g]!;
    if (og.key !== ng.key) return false;
    const node = oldNodes[og.start];
    if (!node) return false;

    if (og.key.startsWith("t:")) {
      if (node.nodeType !== Node.TEXT_NODE) return false;
      const text = inlines
        .slice(ng.start, ng.end)
        .map((inl) => (isText(inl) ? inl.text : ""))
        .join("");
      if ((node as Text).data !== text) (node as Text).data = text;
      for (let k = og.start + 1; k < og.end; k++) oldNodes[k]?.parentNode?.removeChild(oldNodes[k]!);
    } else {
      // Atomic (mention/generic) runs are always size-1 groups on both sides.
      if (ng.end - ng.start !== 1 || og.end - og.start !== 1) return false;
      const inl = inlines[ng.start]!;
      if (inl.type === "mention" && node instanceof HTMLElement) renderMentionNode(node, inl as MentionInline);
    }
    for (let n = ng.start; n < ng.end; n++) newRunNodes[n] = node;
  }
  els.runNodes = newRunNodes;
  return true;
}

/** if DOM text equals model no-op; if run structure is the same, patch text
 * nodes in place; else rebuild the content div's children.
 * `force` bypasses every shortcut and always rebuilds -- used by the
 * MutationObserver's structural-mutation revert, where the DOM (and anything
 * `els.runNodes` points at) can no longer be trusted at all. */
export function patchContent(els: BlockEls, inlines: NonNullable<Block["content"]>, skipDom: boolean, force = false): void {
  if (force) {
    rebuildContent(els, inlines);
    els.lastContent = inlines;
    return;
  }
  if (els.lastContent === inlines) return; // identity fast path
  if (skipDom) {
    els.lastContent = inlines; // composing: model already reflects the DOM we must not touch
    return;
  }
  if (!els.runNodes) {
    // First render of this content div: it's a bare empty <div>, not yet
    // carrying even the empty-content placeholder <br> -- the domText/
    // modelText "already matches" shortcut below is only valid once the DOM
    // has actually been built at least once.
    rebuildContent(els, inlines);
    els.lastContent = inlines;
    return;
  }
  const content = els.content!;
  const oldInlines = els.lastContent;
  const domText = domPlainText(content);
  const modelText = plainTextOf(inlines);
  // Every shortcut below writes through (or trusts) `els.runNodes`, so first
  // check they still ARE the DOM: one live node per old run, and together they
  // account for all of the content's text. A composition (skipDom above only
  // records lastContent) can leave them stale -- in an empty block the browser
  // swaps the placeholder <br> for its own, never-registered text node -- and
  // a stray browser-created text node can sit next to them. Untrusted -> rebuild.
  const runNodes = els.runNodes;
  const trusted =
    !!oldInlines &&
    runNodes.length === oldInlines.length &&
    runNodes.every((n) => !!n && content.contains(n)) &&
    runNodes.map((n) => (n.nodeType === Node.TEXT_NODE ? (n as Text).data : (n.textContent ?? ""))).join("") === domText;
  if (!trusted) {
    rebuildContent(els, inlines);
    els.lastContent = inlines;
    return;
  }
  // Same PLAIN TEXT plus the same run keys still isn't "the DOM already
  // matches": a toggleMark that only MOVES a run boundary (bold extended over
  // the text before it, undo/redo of that) keeps both identical while
  // changing which characters each run holds. Compare each run's own DOM text
  // against the new model run too.
  const sameRunShape = oldInlines.length === inlines.length && oldInlines.every((o, i) => runKey(o) === runKey(inlines[i]!));
  const runTextMatches = sameRunShape && inlines.every((inl, i) => !isText(inl) || (runNodes[i] as Text).data === inl.text);
  if (domText === modelText && runTextMatches) {
    els.lastContent = inlines; // DOM already matches (typical absorb-echo case)
    return;
  }
  // A trailing '\n' needs an extra placeholder <br> after it -- if
  // whether the text ends in '\n' just changed, the in-place nodeValue patch
  // below can't add/remove that <br>, so a same-run-shape update alone isn't
  // enough here; fall through to a full rebuild instead. Found via e2e: a
  // codeBlock's own Enter handler (view/builtins-keymap.ts) inserting a
  // literal '\n' at the end of its text left the (missing) trailing <br>
  // unhandled, and the next character then measured as landing BEFORE the
  // '\n' instead of after it.
  const sameEndsWithNewline = !!oldInlines && plainTextOf(oldInlines).endsWith("\n") === modelText.endsWith("\n");
  const sameShape = sameRunShape && sameEndsWithNewline;
  if (sameShape) {
    // in place: each run's own (trusted, see above) node gets its new text --
    // also correct for a boundary-only shift, since every run keeps its marks.
    for (let i = 0; i < inlines.length; i++) {
      const inl = inlines[i]!;
      const node = runNodes[i]!;
      if (isText(inl) && node.nodeType === Node.TEXT_NODE) {
        if ((node as Text).data !== inl.text) (node as Text).data = inl.text;
      } else if (inl.type === "mention" && node instanceof HTMLElement) {
        renderMentionNode(node, inl as MentionInline);
      }
    }
    els.lastContent = inlines;
    return;
  }
  // run COUNT changed (the only reason sameShape just failed, given
  // sameEndsWithNewline held) -- try the cheaper group-level reconciliation
  // before paying for a full rebuild.
  if (sameEndsWithNewline && reconcileRunGroups(els, oldInlines, inlines)) {
    els.lastContent = inlines;
    return;
  }
  rebuildContent(els, inlines);
  els.lastContent = inlines;
}
