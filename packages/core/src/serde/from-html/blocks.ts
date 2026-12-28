import { TEXT_ALIGN_VALUES } from "../../model/canonical.js";
import { newId } from "../../model/id.js";
import type { Block, Json } from "../../model/types.js";
import { DROP_TAGS, collapseWs, isElementNode, isTextNode, makeParseCtx, matchesSelector, trimEdgeWhitespace } from "./context.js";
import type { Ctx } from "./context.js";
import { sanitizeColorToken } from "./inline-style.js";
import { convertInlineChildren } from "./inlines.js";
import { convertContainerContentAndChildren, convertListContainer, convertListItem } from "./lists.js";
import { codeBlockFromPre, imageBlockFromEl, soleImageChild } from "./media.js";
import { tableBlockFromEl } from "./tables.js";

// ---- block-level -------------------------------------------------------------
export function convertBlockChildren(nodes: ChildNode[], ctx: Ctx): Block[] {
  const out: Block[] = [];
  for (const n of nodes) out.push(...convertOneBlockNode(n, ctx));
  return out;
}

// Reads block-level presentation (text-align style or our own data attributes) off the source
// element onto the single text block it produced. Only whitelisted values survive.
export function applyBlockStyle(el: Element, blocks: Block[]): Block[] {
  if (blocks.length !== 1 || blocks[0]!.content === undefined) return blocks;
  const align = (el.getAttribute("data-jul-editor-text-align") ?? (el as HTMLElement).style?.textAlign ?? "").trim().toLowerCase().replace("-webkit-", "");
  const color = sanitizeColorToken(el.getAttribute("data-jul-editor-block-color"));
  const bg = sanitizeColorToken(el.getAttribute("data-jul-editor-block-bg"));
  const props: Record<string, Json> = { ...blocks[0]!.props };
  if (align !== "left" && (TEXT_ALIGN_VALUES as readonly string[]).includes(align)) props.textAlign = align;
  if (color && color !== "default") props.textColor = color;
  if (bg && bg !== "default") props.backgroundColor = bg;
  return [{ ...blocks[0]!, props }];
}

function convertOneBlockNode(n: ChildNode, ctx: Ctx): Block[] {
  const blocks = convertOneBlockNodeInner(n, ctx);
  return isElementNode(n as ChildNode) && /^(P|H[1-6]|BLOCKQUOTE|LI)$/.test((n as Element).tagName) ? applyBlockStyle(n as Element, blocks) : blocks;
}

function convertOneBlockNodeInner(n: ChildNode, ctx: Ctx): Block[] {
  if (isTextNode(n)) {
    const text = collapseWs(n.textContent ?? "").trim();
    if (text === "") return [];
    return [{ id: newId(), type: "paragraph", props: {}, content: [{ type: "text", text }] }];
  }
  if (!isElementNode(n)) return []; // comments etc.

  const el = n;
  const tag = el.tagName;

  // Custom BlockSpec.fromHTML hooks take priority over the built-in whitelist.
  for (const spec of ctx.registry.blocks.values()) {
    if (spec.fromHTML && matchesSelector(el, spec.fromHTML.selector)) {
      const block = spec.fromHTML.parse(el, makeParseCtx(ctx));
      if (block) return [block];
    }
  }

  if (DROP_TAGS.has(tag)) {
    ctx.lossy.push({ blockId: newId(), type: tag.toLowerCase(), reason: "dropped-element" });
    return [];
  }

  switch (tag) {
    case "P": {
      const img = soleImageChild(el);
      if (img) return [imageBlockFromEl(img, ctx)];
      const content = trimEdgeWhitespace(convertInlineChildren(Array.from(el.childNodes), [], ctx));
      return [{ id: newId(), type: "paragraph", props: {}, content }];
    }
    case "H1":
    case "H2":
    case "H3":
    case "H4":
    case "H5":
    case "H6": {
      // our own model supports heading level up to 6 (clampLevel
      // caps at 6, see builtins-serde.ts) and toHTML emits <h4>-<h6> directly
      // for those -- map every h-tag to its own numeric level instead of
      // clamping to 3, which only ever made sense for foreign markup this
      // model can't otherwise represent (there is none: h1-h6 all map 1:1).
      const level = Number(tag[1]);
      const content = trimEdgeWhitespace(convertInlineChildren(Array.from(el.childNodes), [], ctx));
      return [{ id: newId(), type: "heading", props: { level }, content }];
    }
    case "UL":
      return convertListContainer(el, false, ctx);
    case "OL":
      return convertListContainer(el, true, ctx);
    case "LI":
      // Stray <li> outside a list (malformed paste) -- treat as bullet.
      return [convertListItem(el, false, ctx)];
    case "BLOCKQUOTE": {
      const { content, children } = convertContainerContentAndChildren(el, ctx);
      const block: Block = { id: newId(), type: "quote", props: {}, content };
      if (children.length) block.children = children;
      return [block];
    }
    case "PRE":
      return [codeBlockFromPre(el, ctx)];
    case "HR":
      return [{ id: newId(), type: "divider", props: {} }];
    case "IMG":
      return [imageBlockFromEl(el, ctx)];
    case "TABLE":
      return [tableBlockFromEl(el, ctx)];
    case "BR":
      return [];
    default: {
      const blockType = el.getAttribute("data-jul-editor-type");
      if (blockType && ctx.registry.isKnown(blockType)) {
        const generic = genericJulEditorDispatch(el, blockType, ctx);
        if (generic) return [generic];
      }
      // Unknown container (div/span-at-block-level/section/article/figure/
      // the Google Docs `<b style="font-weight:normal">` wrapper, ...) --
      // unwrap to its children.
      return convertBlockChildren(Array.from(el.childNodes), ctx);
    }
  }
}

// Reconstructs a block from our own toHTML output's non-tag conventions: a
// void figure (`<figure data-jul-editor-type=X data-jul-editor-props='{...}'>`, used by
// chart/diagram/dataTable) or the free-nesting wrapper (`<div data-jul-editor-block
// data-jul-editor-type=X>OWN<div data-jul-editor-children>KIDS</div></div>`).
function genericJulEditorDispatch(el: Element, blockType: string, ctx: Ctx): Block | null {
  const propsAttr = el.getAttribute("data-jul-editor-props");
  if (propsAttr != null) {
    try {
      const props = JSON.parse(propsAttr) as Record<string, Json>;
      return { id: newId(), type: blockType, props };
    } catch {
      ctx.lossy.push({ blockId: newId(), type: blockType, reason: "invalid-jul-editor-props" });
      return null;
    }
  }
  if (tagNameOf(el) === "DIV" && el.hasAttribute("data-jul-editor-block")) {
    const kids = Array.from(el.children);
    const ownEl = kids[0];
    if (!ownEl) return null;
    const ownBlocks = convertOneBlockNode(ownEl, ctx);
    if (ownBlocks.length !== 1) return null;
    const block = ownBlocks[0]!;
    const childrenWrapper = kids.find((k) => k.hasAttribute("data-jul-editor-children"));
    if (childrenWrapper) {
      const children = convertBlockChildren(Array.from(childrenWrapper.childNodes), ctx);
      if (children.length) block.children = children;
    }
    return block;
  }
  return null;
}

function tagNameOf(el: Element): string {
  return el.tagName;
}
