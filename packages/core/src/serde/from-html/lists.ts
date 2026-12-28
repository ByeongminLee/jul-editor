import { newId } from "../../model/id.js";
import type { Block, Inline } from "../../model/types.js";
import { applyBlockStyle, convertBlockChildren } from "./blocks.js";
import { BLOCK_TAGS, isElementNode, isTextNode, trimEdgeWhitespace } from "./context.js";
import type { Ctx } from "./context.js";
import { convertInlineChildren } from "./inlines.js";

export function convertListContainer(el: Element, ordered: boolean, ctx: Ctx): Block[] {
  const out: Block[] = [];
  for (const child of Array.from(el.children)) {
    if (child.tagName === "LI") out.push(...applyBlockStyle(child, [convertListItem(child, ordered, ctx)]));
  }
  return out;
}

// A checkbox belongs to THIS li only if it's part of the li's own
// content run (before any nested list) -- `li.querySelector` searches every
// descendant, so a nested todoListItem's checkbox was making the OUTER
// (non-todo) li a todo too. Mirrors splitOwnAndChildren's own content/children
// split so a checkbox inside a nested <li> is never found here.
function findOwnCheckbox(ownNodes: ChildNode[]): Element | null {
  for (const n of ownNodes) {
    if (!isElementNode(n)) continue;
    if (n.tagName === "INPUT" && (n.getAttribute("type") ?? "").toLowerCase() === "checkbox") return n;
    const found = n.querySelector('input[type="checkbox"]');
    if (found) return found;
  }
  return null;
}

export function convertListItem(li: Element, ordered: boolean, ctx: Ctx): Block {
  const { ownNodes } = splitOwnAndChildren(li);
  const checkbox = findOwnCheckbox(ownNodes);
  const { content, children } = convertContainerContentAndChildren(li, ctx);
  if (checkbox) {
    const checked = (checkbox as HTMLInputElement).checked || checkbox.hasAttribute("checked");
    const block: Block = { id: newId(), type: "todoListItem", props: checked ? { checked: true } : {}, content };
    if (children.length) block.children = children;
    return block;
  }
  const block: Block = { id: newId(), type: ordered ? "orderedListItem" : "bulletListItem", props: {}, content };
  if (children.length) block.children = children;
  return block;
}

// Splits a container's (li/blockquote) direct children into "own content"
// (leading inline-ish nodes, or -- the common Google Docs/Notion pattern -- a
// single leading wrapping <p>) and "children" (everything from the first
// real block-level element onward). Mirrors from-markdown.ts's
// convertListItem/convertBlockquote treatment of marked's own token shape.
function splitOwnAndChildren(el: Element): { ownNodes: ChildNode[]; childNodes: ChildNode[] } {
  const all = Array.from(el.childNodes);
  let breakIdx = -1;
  for (let i = 0; i < all.length; i++) {
    const n = all[i]!;
    if (isElementNode(n) && (BLOCK_TAGS.has(n.tagName) || (n.tagName === "FIGURE" && n.getAttribute("data-jul-editor-type") === "image"))) {
      breakIdx = i;
      break;
    }
  }
  if (breakIdx === -1) return { ownNodes: all, childNodes: [] };

  const breakEl = all[breakIdx] as Element;
  const isLeadingWrap = breakEl.tagName === "P" && all.slice(0, breakIdx).every((n) => isTextNode(n) && (n.textContent ?? "").trim() === "");
  if (isLeadingWrap) {
    return { ownNodes: Array.from(breakEl.childNodes), childNodes: all.slice(breakIdx + 1) };
  }
  return { ownNodes: all.slice(0, breakIdx), childNodes: all.slice(breakIdx) };
}

export function convertContainerContentAndChildren(el: Element, ctx: Ctx): { content: Inline[]; children: Block[] } {
  const { ownNodes, childNodes } = splitOwnAndChildren(el);
  const content = trimEdgeWhitespace(convertInlineChildren(ownNodes, [], ctx));
  const children = convertBlockChildren(childNodes, ctx);
  return { content, children };
}
