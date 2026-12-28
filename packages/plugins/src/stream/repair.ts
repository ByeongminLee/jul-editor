import { scanFences, stepFence, type FenceState } from "./fences.js";

const THEMATIC_BREAK = /^ {0,3}([-*_])( *\1){2,} *$/;
const INDENTED_CODE = /^(?: {4}|\t)/;
const FENCE_CLOSER = /^\s*(?:`{3,}|~{3,})\s*$/;

// Makes an unfinished tail parse like a finished fragment so it can be shown while streaming.
// Only the tail is touched; text already committed to stable blocks never goes through here.

/** Returns the tail with an open fence closed and open inline markers closed in its last paragraph. */
export function repairTail(tail: string): string {
  if (tail === "") return "";
  const fence = scanFences(tail);
  const column = fence.columns?.at(-1) ?? 0;
  if (fence.open) {
    const sep = tail.endsWith("\n") ? "" : "\n";
    // Indented like the content of its list item, otherwise it would open a new fence after the list.
    return tail + sep + " ".repeat(column) + fence.char!.repeat(fence.length!);
  }
  const start = lastBlockStart(tail);
  const last = tail.slice(start);
  // Indented code is literal text, so its markers are not repaired.
  if (INDENTED_CODE.test(last.slice(Math.min(column, last.search(/\S|$/))))) return tail;
  return tail.slice(0, start) + closeInline(last);
}

/** Start of the last block outside fenced code: after a blank line, a closing fence or a rule. */
function lastBlockStart(text: string): number {
  let fence: FenceState = { open: false };
  let start = 0;
  let pos = 0;
  for (const line of text.split("\n")) {
    const wasOpen = fence.open;
    fence = stepFence(fence, line);
    pos += line.length + 1;
    if (wasOpen) {
      // Without a closer the fence ended because this line left its list item.
      if (!fence.open) start = FENCE_CLOSER.test(line) ? pos : pos - line.length - 1;
    } else if (line.trim() === "" || THEMATIC_BREAK.test(line)) {
      start = pos;
    }
  }
  return Math.min(start, text.length);
}

// Inline tokens that matter for repair: escapes, code runs, link targets, brackets, emphasis markers.
// The group matches underscores inside a word of any script, which are plain text.
const INLINE = /\\[\s\S]|`+|\]\(|\]|\[|((?<=[^\s\p{P}\p{S}])_+(?=[^\s\p{P}\p{S}]))|\*\*|~~|__|\*|_/gu;

// A line that cannot belong to the same paragraph as the line before it.
const NEW_BLOCK_LINE = /\n[ \t]*(?:(?:[-+*]|\d{1,9}[.)]|#{1,6})[ \t]|[>|])/;
const MENTION_SCHEME = "jul-editor:";

function closeInline(p: string): string {
  // Nothing but marker characters: closing them would create markup from nothing.
  if (!/[^*_~`\s]/.test(p)) return p;
  const stack: string[] = [];
  let bracket = -1;
  let codeOpen = "";
  let targetOpen = false;
  // Start of a "[@name" or "[#name" link that is not complete yet, and its open bracket count.
  let mention = -1;
  let depth = 0;
  const scan = new RegExp(INLINE.source, "gu");
  let m: RegExpExecArray | null;

  scanLoop: while ((m = scan.exec(p))) {
    const token = m[0];
    const at = m.index;
    if (token[0] === "\\" || m[1]) continue;
    if (token[0] === "`") {
      const run = new RegExp(`(?<!\`)${"`".repeat(token.length)}(?!\`)`, "g");
      run.lastIndex = at + token.length;
      const close = run.exec(p);
      if (!close) {
        codeOpen = token;
        break scanLoop;
      }
      scan.lastIndex = close.index + token.length;
      continue;
    }
    if (token === "](") {
      const label = bracket;
      bracket = -1;
      const close = p.indexOf(")", at + 2);
      if (mention >= 0) depth--;
      if (close < 0) {
        const target = p.slice(at + 2, at + 2 + MENTION_SCHEME.length);
        if (mention < 0 && target !== "" && MENTION_SCHEME.startsWith(target)) mention = label;
        targetOpen = true;
        break scanLoop;
      }
      if (depth === 0) mention = -1;
      scan.lastIndex = close + 1;
      continue;
    }
    if (token === "[") {
      bracket = at;
      if (mention >= 0) depth++;
      else if (/[@#]/.test(p[at + 1] ?? "")) {
        mention = at;
        depth = 1;
      }
      continue;
    }
    if (token === "]") {
      bracket = -1;
      // At the very end of the text a target may still follow.
      if (mention >= 0 && --depth === 0 && at + 1 < p.length) mention = -1;
      continue;
    }
    // Emphasis-like markers: a marker that follows whitespace cannot close, and one that
    // precedes whitespace cannot open.
    const prev = p[at - 1] ?? " ";
    const next = p[at + token.length] ?? " ";
    const canOpen = !/\s/.test(next);
    const canClose = !/\s/.test(prev);
    if (stack.includes(token) && canClose) {
      stack.splice(stack.lastIndexOf(token), 1);
    } else if (canOpen) {
      stack.push(token);
    }
  }

  // A mention may resolve to a name the reader must not see, so its stored name waits for the target.
  if (mention >= 0 && !NEW_BLOCK_LINE.test(p.slice(mention))) return closeInline(p.slice(0, mention));

  let head = p;
  if (bracket >= 0 && !targetOpen) head = p.slice(0, bracket) + "\\" + p.slice(bracket);
  const closers = (targetOpen ? ")" : "") + codeOpen + stack.slice().reverse().join("");
  return head + closers;
}
