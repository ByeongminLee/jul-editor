import type { Inline, Mark } from "../../model/types.js";
import type { Op, Point } from "../types.js";
import { replaceContentOp } from "./ops.js";

// ---- insertText -------------------------------------------------------------

export function buildInsertTextOps(point: Point, text: string, marks?: Mark[]): Op[] {
  if (text.length === 0) return [];
  const inline: Inline = marks && marks.length ? { type: "text", text, marks } : { type: "text", text };
  return [replaceContentOp(point.blockId, point.offset, point.offset, [inline])];
}
