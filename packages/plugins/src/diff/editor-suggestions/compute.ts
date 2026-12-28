import type { Decoration, Doc, Editor, Registry } from "@jul-editor/core";
import { computeInlineDiff } from "../inline-diff.js";
import type { InlineChange, InlineDiffBlock } from "../inline-diff.js";
import { flatten } from "./flatten.js";
import { SUGGESTION_CLASSES } from "./labels-css.js";
import type { SuggestionState } from "./state.js";
import { EMPTY_DIFF } from "./types.js";
import type { Anchor, EditorSuggestionsOptions, FlatInfo } from "./types.js";

export interface ComputeCtx {
  editor: Editor;
  state: SuggestionState;
  ui: { showControl(id: string): void; hideControl(): void };
  registry: Registry;
  perspective: "base" | "proposed";
  key: string;
  opts: EditorSuggestionsOptions;
  showControls: boolean;
  sides: () => { before: Doc; after: Doc } | null;
}

function ghost(tag: "ins" | "del", text: string, changeId: string): () => HTMLElement {
  return () => {
    const el = document.createElement(tag);
    el.className = tag === "ins" ? SUGGESTION_CLASSES.ins : SUGGESTION_CLASSES.del;
    el.setAttribute("data-change", changeId);
    el.setAttribute("data-jul-editor-suggest-ghost", tag);
    el.textContent = text.replace(/￼/g, "");
    return el;
  };
}

// Recomputes the diff and pushes the decorations (changes, ghost widgets, anchors) to the editor.
export function createCompute(ctx: ComputeCtx) {
  const { editor, state, ui, registry, perspective, key, opts, showControls, sides } = ctx;

  function compute(): void {
    if (state.destroyed) return;
    const s = sides();
    const diff = s ? computeInlineDiff(s.before, s.after, { registry, attribute: opts.attribute, granularity: opts.granularity }) : EMPTY_DIFF;
    state.diff = diff;
    const mine = editor.getDoc();
    const mineIdx = flatten(mine.blocks);
    const otherIdx = state.other ? flatten(state.other.blocks) : new Map<string, FlatInfo>();
    const decos: Decoration[] = [];
    const controlled = new Set<string>();
    const nextBlockChange = new Map<string, string>();
    // zero-size anchor so every change has an element the floating control can sit on, even a
    // props/move change or a void block with no text of its own
    const control = (change: InlineChange | undefined, at: Anchor): void => {
      if (!showControls || !change || controlled.has(change.id)) return;
      controlled.add(change.id);
      if (!nextBlockChange.has(at.blockId) || change.kind !== "text") nextBlockChange.set(at.blockId, change.id);
      decos.push({
        blockId: at.blockId,
        offset: at.offset,
        render: () => {
          const a = document.createElement("span");
          a.setAttribute("data-jul-editor-suggest-anchor", "");
          a.setAttribute("data-change", change.id);
          a.setAttribute("aria-hidden", "true");
          return a;
        },
      });
    };
    const range = (blockId: string, from: number, to: number, kind: "ins" | "del" | "fmt", changeId: string): void => {
      if (to > from) decos.push({ blockId, from, to, class: SUGGESTION_CLASSES[kind], attrs: { "data-change": changeId } });
    };
    // nearest block of the editor that precedes `id` in the other document (anchor for ghost blocks)
    const anchorFor = (id: string): Anchor | null => {
      let cursor: string | null = id;
      while (cursor !== null) {
        const info = otherIdx.get(cursor);
        if (!info) break;
        for (let i = info.index - 1; i >= 0; i--) {
          const m = mineIdx.get(info.siblings[i]!);
          if (m?.hasContent) return { blockId: info.siblings[i]!, offset: m.contentLen };
        }
        cursor = info.parentId;
        const m = cursor !== null ? mineIdx.get(cursor) : undefined;
        if (cursor !== null && m?.hasContent) return { blockId: cursor, offset: m.contentLen };
      }
      const first = mine.blocks.find((b) => b.content !== undefined);
      return first ? { blockId: first.id, offset: 0 } : null;
    };

    const ghostKind = perspective === "base" ? "insert" : "delete"; // status of a block only the other document has
    const coverKindHere = perspective === "base" ? "delete" : "insert"; // status of a block only the editor has
    const walk = (blocks: InlineDiffBlock[]): void => {
      for (const b of blocks) {
        const info = mineIdx.get(b.id);
        const own = b.changeIds.map((id) => diff.changeById.get(id)).filter((c): c is InlineChange => !!c);
        if (info) {
          const start: Anchor = { blockId: b.id, offset: 0 };
          const end: Anchor = { blockId: b.id, offset: info.contentLen };
          // a whole block (and its descendants) that only the editor has
          if (b.status === coverKindHere && b.coverId) {
            range(b.id, 0, info.contentLen, perspective === "base" ? "del" : "ins", b.coverId);
            control(diff.changeById.get(b.coverId), info.hasContent ? end : start);
          }
          if (b.segments) {
            let off = 0;
            let hunk: { change: InlineChange; at: Anchor } | null = null;
            let prev: string | undefined;
            for (const seg of b.segments) {
              if (seg.changeId !== prev && hunk) {
                control(hunk.change, hunk.at);
                hunk = null;
              }
              prev = seg.changeId;
              const len = seg.text.length;
              const change = seg.changeId ? diff.changeById.get(seg.changeId) : undefined;
              if (seg.kind === "same") {
                off += len;
                continue;
              }
              if (seg.kind === "fmt") {
                range(b.id, off, off + len, "fmt", seg.changeId!);
                off += len;
              } else if (seg.kind === "ins") {
                if (perspective === "proposed") {
                  range(b.id, off, off + len, "ins", seg.changeId!);
                  off += len;
                } else decos.push({ blockId: b.id, offset: off, render: ghost("ins", seg.text, seg.changeId!) });
              } else if (perspective === "base") {
                range(b.id, off, off + len, "del", seg.changeId!);
                off += len;
              } else decos.push({ blockId: b.id, offset: off, render: ghost("del", seg.text, seg.changeId!) });
              if (change) hunk = { change, at: { blockId: b.id, offset: off } };
            }
            if (hunk) control(hunk.change, hunk.at);
          }
          for (const c of own) if (c.kind === "props" || c.kind === "move") control(c, start);
        } else if (b.status === ghostKind && b.coverId && b.changeIds[0] === b.coverId) {
          // a whole block that exists only in the other document: preview it as a ghost line
          const change = diff.changeById.get(b.coverId);
          const at = anchorFor(b.id);
          if (change && at) {
            const text = (b.block.content ?? []).map((i) => (i.type === "text" ? (i as { text: string }).text : "")).join("");
            decos.push({ blockId: at.blockId, offset: at.offset, render: ghost(perspective === "base" ? "ins" : "del", ` ${text || b.type}`, change.id) });
            control(change, at);
          }
        }
        walk(b.children);
      }
    };
    walk(diff.blocks);
    state.blockChange = nextBlockChange;
    editor.setDecorations(key, decos);
    // keep the control in sync with the new geometry; drop it when its change is gone
    if (state.activeId && !diff.changeById.has(state.activeId)) ui.hideControl();
    else if (state.activeId) {
      const id = state.activeId;
      state.activeId = null;
      ui.showControl(id);
    }
    for (const l of [...state.listeners]) l();
  }

  return compute;
}
