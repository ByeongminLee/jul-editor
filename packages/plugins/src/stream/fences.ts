// Fenced code tracking shared by the splitter and the repair step. Works line by line so a
// partially streamed document can be scanned without a full parse.

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

// A list marker with the spaces after it, and lines that start a block of their own.
const LIST_ITEM = /^( {0,3}(?:[-*+]|(\d{1,9})[.)]))( +|$)/;
const THEMATIC_BREAK = /^ {0,3}([-*_])( *\1){2,} *$/;
const BLOCK_START = /^ {0,3}(?:`{3}|~{3}|#{1,6}(?: |$)|>|<(?:[a-z]|!--)|(?:[-*+]|\d{1,9}[.)])(?: |$))/i;

export interface FenceState {
  open: boolean;
  char?: string;
  length?: number;
  /** Content columns of the list items the last line is in, outermost first. */
  columns?: number[];
  /** True when the last line was paragraph text, which a less indented line may continue. */
  paragraph?: boolean;
}

const CLOSED: FenceState = { open: false };

/** Removes one trailing "\r" so that CRLF lines match the same patterns as LF lines. */
export function stripCR(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

/** Replaces tabs with the spaces they stand for, so that columns can be counted. */
function expandTabs(line: string): string {
  let shift = 0;
  return line.replace(/\t/g, (_, at: number) => {
    const width = 4 - ((at + shift) % 4);
    shift += width - 1;
    return " ".repeat(width);
  });
}

/** Advances the fence state by one line. A closer uses the opener's character and is at least as long. */
export function stepFence(state: FenceState, raw: string): FenceState {
  const line = expandTabs(stripCR(raw));
  if (line.trim() === "") return state.paragraph ? { ...state, paragraph: false } : state;

  // A line left of an item's content ends the item, and any fence in it, unless it continues a paragraph.
  let columns = state.columns ?? [];
  const lead = line.search(/\S/);
  const inside = columns.filter((column) => column <= lead);
  const left = inside.length < columns.length && (!state.paragraph || BLOCK_START.test(line) || THEMATIC_BREAK.test(line));
  if (left) columns = inside;

  let body = line.slice(Math.min(lead, columns.at(-1) ?? 0));
  if (state.open && !left) {
    const m = FENCE_CLOSE.exec(body);
    if (m && m[1]![0] === state.char && m[1]!.length >= state.length!) return { open: false, columns };
    return { ...state, paragraph: !BLOCK_START.test(body) };
  }

  let item: RegExpExecArray | null;
  while (!THEMATIC_BREAK.test(body) && (item = LIST_ITEM.exec(body))) {
    // Only a list that starts at 1 can interrupt a paragraph.
    if (state.paragraph && !left && columns.length === 0 && item[2] && Number(item[2]) !== 1) break;
    // An empty item, or one that starts with indented code, has its content one column after the marker.
    const spaces = item[3]!.length;
    const width = item[1]!.length + (spaces > 4 ? 1 : Math.max(spaces, 1));
    columns = [...columns, (columns.at(-1) ?? 0) + width];
    body = body.slice(width);
  }
  const m = FENCE_OPEN.exec(body);
  // Backtick info strings may not contain backticks, otherwise the line is inline code.
  if (!m || (m[1]![0] === "`" && m[2]!.includes("`"))) {
    return { open: false, columns, paragraph: body.trim() !== "" && !BLOCK_START.test(body) && !THEMATIC_BREAK.test(body) };
  }
  return { open: true, char: m[1]![0], length: m[1]!.length, columns };
}

/** Reports whether text ends inside an open fenced code block. A partial last line counts. */
export function scanFences(text: string): FenceState {
  let state = CLOSED;
  for (const line of text.split("\n")) state = stepFence(state, line);
  return state;
}
