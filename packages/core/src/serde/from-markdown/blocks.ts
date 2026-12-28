import { newId } from "../../model/id.js";
import type { FromMarkdownBlockCtx, MarkdownBlockToken, ParseCtx, Registry } from "../../model/schema.js";
import type { Block, Inline, Json, TextInline } from "../../model/types.js";
import { sanitizeImageSource, sanitizeUrl } from "../../model/url.js";
import { CODE_TAB_PLACEHOLDER, EMPTY_MD_PLACEHOLDER } from "../escape.js";
import { embedLinkToBlock } from "../media-serde.js";
import type { LossyEntry } from "../types.js";
import type { Token, Tokens } from "marked";
import { inlineTokensToInlines, plainText } from "./inlines.js";
import { lexerFor } from "./lexer.js";

export function convertBlockTokens(tokens: Token[], registry: Registry, lossy: LossyEntry[]): Block[] {
  const out: Block[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const hooked = tryBlockHooks(tokens, i, registry, lossy);
    if (hooked) {
      out.push(...hooked.blocks);
      i += hooked.consumed;
      continue;
    }
    out.push(...convertOneBlockToken(tokens[i]!, registry, lossy));
  }
  return out;
}

/** BlockSpec.fromMarkdownBlock dispatch: first hook (registry order) returning non-null wins. */
function tryBlockHooks(tokens: Token[], i: number, registry: Registry, lossy: LossyEntry[]): { blocks: Block[]; consumed: number } | null {
  const t = tokens[i]!;
  if (t.type === "space") return null;
  let ctx: FromMarkdownBlockCtx | undefined;
  let following: MarkdownBlockToken[] | undefined;
  for (const spec of registry.blocks.values()) {
    const hook = spec.fromMarkdownBlock;
    if (!hook) continue;
    ctx ??= {
      ...makeParseCtx(registry, lossy),
      default: () => convertOneBlockToken(t, registry, lossy),
      get following() {
        return following ??= tokens.slice(i + 1).map(toHookToken);
      },
      parseMarkdown: (md) => convertBlockTokens(lexerFor(registry).lexer(md), registry, lossy),
      parseInline: (md) => {
        const b = convertBlockTokens(lexerFor(registry).lexer(md), registry, lossy)[0];
        return b?.content ?? [];
      },
    };
    const r = hook(toHookToken(t), ctx);
    if (!r) continue;
    if (Array.isArray(r)) return { blocks: r, consumed: 0 };
    if ("blocks" in r) return { blocks: r.blocks, consumed: Math.max(0, Math.min(r.consumed, tokens.length - i - 1)) };
    return { blocks: [r], consumed: 0 };
  }
  return null;
}

function toHookToken(t: Token): MarkdownBlockToken {
  const g = t as Tokens.Generic;
  return { type: t.type, raw: t.raw ?? "", text: typeof g.text === "string" ? g.text : (t.raw ?? "") };
}

function convertOneBlockToken(t: Token, registry: Registry, lossy: LossyEntry[]): Block[] {
  switch (t.type) {
    case "space":
      return [];
    case "def": {
      const tk = t as Tokens.Def;
      lossy.push({ blockId: `def:${tk.tag}`, type: "def", reason: "reference-definition" });
      return [];
    }
    case "hr":
      return [{ id: newId(), type: "divider", props: {} }];
    case "heading": {
      const tk = t as Tokens.Heading;
      return [{ id: newId(), type: "heading", props: { level: tk.depth }, content: inlineTokensToInlines(tk.tokens ?? [], [], registry, lossy) }];
    }
    case "paragraph": {
      const tk = t as Tokens.Paragraph;
      return [paragraphTokensToBlock(tk.tokens ?? [], registry, lossy)];
    }
    case "code":
      return [codeTokenToBlock(t as Tokens.Code, registry, lossy)];
    case "blockquote":
      return [convertBlockquote(t as Tokens.Blockquote, registry, lossy)];
    case "list": {
      const tk = t as Tokens.List;
      return tk.items.map((item) => convertListItem(item, tk.ordered, registry, lossy));
    }
    case "table":
      return [convertTable(t as Tokens.Table, registry, lossy)];
    case "html": {
      const tk = t as Tokens.HTML;
      lossy.push({ blockId: newId(), type: "html", reason: "raw-html" });
      return [{ id: newId(), type: "paragraph", props: {}, content: [{ type: "text", text: tk.text }] }];
    }
    default:
      lossy.push({ blockId: newId(), type: t.type, reason: "unknown-type" });
      return [];
  }
}

function paragraphTokensToBlock(tokens: Token[], registry: Registry, lossy: LossyEntry[]): Block {
  if (tokens.length === 1 && tokens[0]!.type === "image") {
    return imageTokenToBlock(tokens[0] as Tokens.Image);
  }
  // a paragraph that's exactly one youtube/vimeo link converts back
  // to an embed block -- the reverse of embed.toMarkdown's own
  // `[title or url](url)` export (see media-serde.ts's embedLinkToBlock).
  // x/link providers are deliberately NOT recognized here (embed.toMarkdown
  // never round-trips those -- see its own comment), so a plain link stays
  // a plain link, same as any other paragraph-of-one-link.
  if (tokens.length === 1 && tokens[0]!.type === "link") {
    const linkTk = tokens[0] as Tokens.Link;
    const href = sanitizeUrl(linkTk.href, "link");
    if (href !== null) {
      const embed = embedLinkToBlock(href, plainText(linkTk.tokens ?? []));
      if (embed) return embed;
    }
  }
  const content = stripEmptyPlaceholder(inlineTokensToInlines(tokens, [], registry, lossy));
  return { id: newId(), type: "paragraph", props: {}, content };
}

// The placeholder toMarkdown emits for an otherwise-empty
// inline-content block (paragraph/list-item/quote own content, see
// builtins-serde.ts) parses back as ordinary text -- strip it back to
// genuinely empty content here, the one place all of those paths converge.
function stripEmptyPlaceholder(content: Inline[]): Inline[] {
  if (content.length === 1) {
    const only = content[0]!;
    if (only.type === "text" && (only as TextInline).text === EMPTY_MD_PLACEHOLDER && !(only as TextInline).marks?.length) {
      return [];
    }
  }
  return content;
}

function imageTokenToBlock(img: Tokens.Image): Block {
  const src = sanitizeImageSource(img.href) ?? "";
  // img.text is the RAW (unescaped) source of the alt label --
  // img.tokens is the already-resolved form (an "escape" token's `\*`
  // decoded to a plain "*"), reusing the same plainText() helper `link`
  // tokens already rely on below.
  const props: Record<string, Json> = { src, alt: plainText(img.tokens ?? []) };
  // the image title (`![alt](src "caption")`) round-trips as caption;
  // width/align have no markdown spelling, see image.toMarkdown's own
  // conditional lossy report.
  if (img.title) props.caption = img.title;
  return { id: newId(), type: "image", props };
}

function makeParseCtx(registry: Registry, lossy: LossyEntry[]): ParseCtx {
  return {
    registry,
    sanitizeUrl,
    lossy: (blockId, type, reason) => lossy.push({ blockId, type, reason }),
  };
}

// Fenced code blocks: dispatched by info-string language tag through the
// registry (BlockSpec.fromMarkdown.fence/.parse) -- see builtins-serde.ts for
// mermaid/jul-editor-chart/jul-editor-datatable. A tag matching no registered block
// (including a parse() that returns null, e.g. malformed JSON) falls back to
// a plain codeBlock.
function codeTokenToBlock(tk: Tokens.Code, registry: Registry, lossy: LossyEntry[]): Block {
  const langRaw = (tk.lang ?? "").trim().split(/\s+/)[0] ?? "";
  for (const spec of registry.blocks.values()) {
    const hook = spec.fromMarkdown;
    const fenceMatches = hook !== undefined && (Array.isArray(hook.fence) ? hook.fence.includes(langRaw) : hook.fence === langRaw);
    if (fenceMatches && hook) {
      const block = hook.parse({ text: tk.text }, makeParseCtx(registry, lossy));
      if (block) return block;
      break;
    }
  }
  // unconditionally reverse the nested-tab placeholder swap (a
  // no-op when it was never applied -- see codeBlock.toMarkdown/
  // CODE_TAB_PLACEHOLDER's own comment).
  const text = tk.text.split(CODE_TAB_PLACEHOLDER).join("\t");
  return { id: newId(), type: "codeBlock", props: { language: langRaw }, content: [{ type: "text", text }] };
}

function convertBlockquote(tk: Tokens.Blockquote, registry: Registry, lossy: LossyEntry[]): Block {
  const inner = convertBlockTokens(tk.tokens ?? [], registry, lossy);
  let content: Inline[] = [];
  let children = inner;
  if (inner.length && inner[0]!.type === "paragraph") {
    content = inner[0]!.content ?? [];
    children = inner.slice(1);
  }
  const block: Block = { id: newId(), type: "quote", props: {}, content };
  if (children.length) block.children = children;
  return block;
}

function convertListItem(item: Tokens.ListItem, ordered: boolean, registry: Registry, lossy: LossyEntry[]): Block {
  let checked: boolean | undefined;
  let contentTokens: Token[] | undefined;
  const children: Block[] = [];

  for (const t of item.tokens) {
    if (t.type === "checkbox") {
      checked = (t as Tokens.Checkbox).checked;
      continue;
    }
    if (t.type === "space") continue;
    if (!contentTokens && (t.type === "paragraph" || t.type === "text")) {
      // For a *loose* task item, marked nests the checkbox token inside
      // this wrapper (item.tokens[0].tokens[0]) instead of as a sibling of
      // it (verified empirically) -- the tight case is already handled by
      // the top-level "checkbox" branch above.
      let inner = (t as Tokens.Paragraph | Tokens.Text).tokens ?? [];
      if (inner.length && inner[0]!.type === "checkbox") {
        checked = (inner[0] as Tokens.Checkbox).checked;
        inner = inner.slice(1);
      }
      contentTokens = inner;
      continue;
    }
    children.push(...(tryBlockHooks([t], 0, registry, lossy)?.blocks ?? convertOneBlockToken(t, registry, lossy)));
  }

  const content = paragraphTokensToBlock(contentTokens ?? [], registry, lossy);
  const type = item.task ? "todoListItem" : ordered ? "orderedListItem" : "bulletListItem";
  const props: Record<string, Json> = item.task ? { checked: !!checked } : {};
  const block: Block = { id: newId(), type, props };
  if (content.type === "paragraph") {
    block.content = content.content ?? [];
  } else {
    block.content = [];
    children.unshift(content);
  }
  if (children.length) block.children = children;
  return block;
}

function convertTable(tk: Tokens.Table, registry: Registry, lossy: LossyEntry[]): Block {
  const cellBlock = (cell: Tokens.TableCell): Block => ({
    id: newId(),
    type: "tableCell",
    props: {},
    content: inlineTokensToInlines(cell.tokens ?? [], [], registry, lossy),
  });
  const headerRow: Block = { id: newId(), type: "tableRow", props: {}, children: tk.header.map(cellBlock) };
  const bodyRows: Block[] = tk.rows.map((row) => ({ id: newId(), type: "tableRow", props: {}, children: row.map(cellBlock) }));
  return { id: newId(), type: "table", props: { headerRow: true }, children: [headerRow, ...bodyRows] };
}
