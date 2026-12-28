import type { LineScanner } from "./scanner.js";

/** A hand-written line lexer. `S` is the state carried from one line to the
 * next (e.g. "inside a block comment"); it must be comparable with `===`. */
export interface LineLexer<S extends string | number> {
  readonly initial: S;
  /** Lexes one line starting in `state`, emits tokens into `out`, and returns
   * the state at the end of the line. */
  lexLine(line: string, state: S, out: LineScanner): S;
}
