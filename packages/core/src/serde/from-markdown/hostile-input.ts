import { newId } from "../../model/id.js";
import type { LossyEntry } from "../types.js";

// paste-DoS guards. Both of marked's own tokenizers are used
// as-is (no patching a third-party parser) -- instead the raw source is
// pre-scanned for the two specific pathological shapes and neutralized
// BEFORE lexing, so marked never sees them.
const MAX_BLOCKQUOTE_DEPTH = 64;

const HOSTILE_INLINE_LIMIT = 3000;

const MAX_DELIMITER_RUNS = 1000;
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/;

/** Limit recursive quotes and dense emphasis scans outside fenced code. */
export function capHostileInput(md: string, lossy: LossyEntry[]): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let prose: string[] = [];
  let fence = "";
  let truncated = false;
  let flagged = false;

  const flush = () => {
    if (prose.length === 0) return;
    const text = prose.join("\n");
    if (text.length > HOSTILE_INLINE_LIMIT && (text.match(/[*_~]+/g)?.length ?? 0) > MAX_DELIMITER_RUNS) {
      flagged = true;
      out.push(text.replace(/[*_~]/g, "\\$&"));
    } else {
      out.push(text);
    }
    prose = [];
  };

  for (const line of lines) {
    const marker = FENCE_LINE.exec(line)?.[1];
    if (fence) {
      out.push(line);
      if (marker?.startsWith(fence) && line.trim() === marker) fence = "";
      continue;
    }
    if (marker && (marker[0] === "~" || !line.trimStart().slice(marker.length).includes("`"))) {
      flush();
      fence = marker;
      out.push(line);
      continue;
    }
    if (line.trim() === "") {
      flush();
      out.push(line);
      continue;
    }
    const run = /^(?:[ \t]{0,3}>[ \t]?)+/.exec(line)?.[0];
    if (!run || run.length <= MAX_BLOCKQUOTE_DEPTH) {
      prose.push(line);
      continue;
    }
    let depth = 0;
    const capped = run.replace(/>/g, () => ++depth > MAX_BLOCKQUOTE_DEPTH ? "\\>" : ">");
    if (depth > MAX_BLOCKQUOTE_DEPTH) truncated = true;
    prose.push(capped + line.slice(run.length));
  }
  flush();
  if (truncated) lossy.push({ blockId: newId(), type: "blockquote", reason: "depth-limit" });
  if (flagged) lossy.push({ blockId: newId(), type: "paragraph", reason: "hostile-input-capped" });
  return out.join("\n");
}
