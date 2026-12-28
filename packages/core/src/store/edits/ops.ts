import type { Inline } from "../../model/types.js";
import type { Op } from "../types.js";

export function replaceContentOp(id: string, from: number, to: number, inlines: Inline[]): Op {
  return { type: "replaceContent", id, from, to, inlines };
}
export function removeBlockOp(id: string): Op {
  return { type: "removeBlock", id };
}
export function moveBlockOp(id: string, newParentId: string | null, index: number): Op {
  return { type: "moveBlock", id, newParentId, index };
}
