import type { Doc } from "@jul-editor/core";
import type { FlatInfo } from "./types.js";

export function flatten(blocks: Doc["blocks"], out: Map<string, FlatInfo> = new Map(), parentId: string | null = null): Map<string, FlatInfo> {
  const ids = blocks.map((b) => b.id);
  blocks.forEach((b, index) => {
    const len = (b.content ?? []).reduce((n, i) => n + (i.type === "text" ? (i as { text: string }).text.length : 1), 0);
    out.set(b.id, { parentId, index, siblings: ids, contentLen: len, hasContent: b.content !== undefined });
    if (b.children) flatten(b.children, out, b.id);
  });
  return out;
}
