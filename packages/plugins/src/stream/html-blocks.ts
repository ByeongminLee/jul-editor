import { stripCR } from "./fences.js";

// Raw HTML blocks whose end condition is not a blank line (CommonMark HTML block types 1 to 5).
// Such a block may contain blank lines, so the splitter must not cut inside it. Other HTML
// blocks end at a blank line and need no tracking here.

export interface HtmlState {
  /** Set while a block is open: the line that closes it. */
  until: RegExp | null;
}

const OPENERS: Array<{ start: RegExp; end: (match: RegExpExecArray) => RegExp }> = [
  { start: /^ {0,3}<(pre|script|style|textarea)(?=[\s>]|$)/i, end: (m) => new RegExp(`</${m[1]}>`, "i") },
  { start: /^ {0,3}<!--/, end: () => /-->/ },
  { start: /^ {0,3}<\?/, end: () => /\?>/ },
  { start: /^ {0,3}<![A-Za-z]/, end: () => />/ },
  { start: /^ {0,3}<!\[CDATA\[/, end: () => /\]\]>/ },
];

const CLOSED: HtmlState = { until: null };

/**
 * Advances the HTML block state by one line. Outside a block, a matching opener starts one;
 * the block ends on the same line when its end condition already appears after the opener.
 */
export function stepHtml(state: HtmlState, raw: string): HtmlState {
  const line = stripCR(raw);
  if (state.until) return state.until.test(line) ? CLOSED : state;
  for (const opener of OPENERS) {
    const m = opener.start.exec(line);
    if (!m) continue;
    const end = opener.end(m);
    return end.test(line.slice(m[0].length)) ? CLOSED : { until: end };
  }
  return CLOSED;
}
