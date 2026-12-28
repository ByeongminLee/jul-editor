// Decision block: a list-like line that is either decided or still open. Content is inline text and it
// can hold children, like a list item. The state is stored as `decided` (false is the default and is not
// written). The view adds a visible text label ("Decided" / "Open") next to a marker, so the state never
// depends on color alone.
//
// Serde: markdown `[DECIDED] text` / `[OPEN] text` (a paragraph whose first word is the marker; read back
// through ctx.default(), so marks and links in the text survive). html `<div data-jul-editor-type="decision"
// data-decided="true">`. Both keep the state, so nothing is lost.
import { defineBlock, getProp, newId } from "@jul-editor/core";
import type { Block, Inline, Json } from "@jul-editor/core";
import { blocksFromHTML, inlinesFromHTML } from "../notion-shared/html-parse.js";
import type { SlashItem } from "../slash.js";

const MARK_RE = /^\[(DECIDED|OPEN)\][ \t]*/;

/** Strips a leading `[DECIDED]` / `[OPEN]` marker from the first text run. */
function stripMarker(inlines: Inline[]): { decided: boolean; inlines: Inline[] } | null {
  const first = inlines[0];
  if (!first || first.type !== "text") return null;
  const m = MARK_RE.exec((first as { text: string }).text);
  if (!m) return null;
  const rest = (first as { text: string }).text.slice(m[0].length);
  const next = rest ? [{ ...first, text: rest } as Inline, ...inlines.slice(1)] : inlines.slice(1);
  return { decided: m[1] === "DECIDED", inlines: next };
}

export const decisionBlock = defineBlock({
  type: "decision",
  content: "inline",
  children: "any",
  decorated: true,
  props: { decided: false },
  wrapperAttrs: (block) => ({ "data-decided": block.props.decided === true ? "true" : "false" }),
  fromMarkdownBlock(token, ctx) {
    if (token.type !== "paragraph" || !MARK_RE.test(token.text)) return null;
    const para = ctx.default()[0];
    const parsed = para && stripMarker(para.content ?? []);
    if (!para || !parsed) return null;
    const props: Record<string, Json> = parsed.decided ? { decided: true } : {};
    const out: Block = { id: para.id, type: "decision", props, content: parsed.inlines };
    if (para.children?.length) out.children = para.children;
    return out;
  },
  toMarkdown(block, ctx) {
    const decided = getProp(block, "decided", ctx.registry) === true;
    return `[${decided ? "DECIDED" : "OPEN"}] ${ctx.inlines(block.content)}`;
  },
  toHTML(block, ctx) {
    const decided = getProp(block, "decided", ctx.registry) === true;
    const kids = block.children && block.children.length ? `<div data-decision-children>${ctx.children()}</div>` : "";
    return `<div data-jul-editor-type="decision" data-decided="${decided}"><div data-decision-content>${ctx.inlines(block.content)}</div>${kids}</div>`;
  },
  toText(block, ctx) {
    const decided = getProp(block, "decided", ctx.registry) === true;
    const own = `${"  ".repeat(ctx.indent)}[${decided ? "DECIDED" : "OPEN"}] ${ctx.inlines(block.content)}`;
    return block.children && block.children.length ? `${own}\n${ctx.children()}` : own;
  },
  fromHTML: {
    selector: 'div[data-jul-editor-type="decision"]',
    parse(el, ctx): Block {
      const block: Block = {
        id: newId(),
        type: "decision",
        props: el.getAttribute("data-decided") === "true" ? { decided: true } : {},
        content: inlinesFromHTML(el.querySelector("[data-decision-content]"), ctx),
      };
      const children = blocksFromHTML(el.querySelector("[data-decision-children]"), ctx);
      if (children.length) block.children = children;
      return block;
    },
  },
});

export const decisionSlashItems: Array<SlashItem & { id: string }> = [
  {
    id: "decision-open",
    type: "decision",
    title: "Decision (open)",
    keywords: ["decision", "decide", "open", "undecided", "결정", "미정", "결정 필요", "안건"],
    create: () => ({ id: newId(), type: "decision", props: {}, content: [] }),
  },
  {
    id: "decision-decided",
    type: "decision",
    title: "Decision (decided)",
    keywords: ["decision", "decided", "done", "결정", "결정됨", "확정"],
    create: () => ({ id: newId(), type: "decision", props: { decided: true }, content: [] }),
  },
];
