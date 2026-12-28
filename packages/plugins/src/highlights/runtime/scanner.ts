import type { HighlightRange } from "@jul-editor/core";
import { isDigit, isIdentPart, isIdentStart } from "./char-class.js";

// Cursor over one line. Positions (pos, peek, emit's from/to) are line-local;
// emitted tokens are stored with absolute offsets (lineOffset added).
export class LineScanner {
  pos = 0;
  readonly tokens: HighlightRange[] = [];

  constructor(
    readonly line: string,
    readonly lineOffset: number,
  ) {}

  eof(): boolean {
    return this.pos >= this.line.length;
  }

  /** Character `n` ahead of pos, or "" past the end of the line. */
  peek(n = 0): string {
    return this.line.charAt(this.pos + n);
  }

  startsWith(s: string): boolean {
    return this.line.startsWith(s, this.pos);
  }

  eat(s: string): boolean {
    if (!this.startsWith(s)) return false;
    this.pos += s.length;
    return true;
  }

  scanWhile(pred: (c: string) => boolean): void {
    while (!this.eof() && pred(this.line.charAt(this.pos))) this.pos++;
  }

  scanIdentifier(): void {
    if (!isIdentStart(this.peek())) return;
    this.pos++;
    this.scanWhile(isIdentPart);
  }

  /** Decimal, 0x/0o/0b, fraction, exponent, `_` separators and a bigint `n`
   * suffix. Does nothing when pos is not on a number. */
  scanNumber(): void {
    const digitOrSep = (c: string) => isDigit(c) || c === "_";
    if (this.peek() === "0" && /[xXoObB]/.test(this.peek(1))) {
      this.pos += 2;
      this.scanWhile((c) => /[0-9a-fA-F_]/.test(c));
    } else if (isDigit(this.peek()) || (this.peek() === "." && isDigit(this.peek(1)))) {
      this.scanWhile(digitOrSep);
      if (this.peek() === "." && isDigit(this.peek(1))) {
        this.pos++;
        this.scanWhile(digitOrSep);
      }
      if (/[eE]/.test(this.peek())) {
        const sign = /[+-]/.test(this.peek(1)) ? 2 : 1;
        if (isDigit(this.peek(sign))) {
          this.pos += sign;
          this.scanWhile(digitOrSep);
        }
      }
    } else {
      return;
    }
    if (this.peek() === "n") this.pos++;
  }

  /** Expects the opening quote at pos. Consumes through the closing quote and
   * returns true; returns false with pos at line end when the line ends first. */
  scanQuoted(quote: string, escape = "\\"): boolean {
    if (!this.eat(quote)) return false;
    while (!this.eof()) {
      const c = this.line.charAt(this.pos);
      if (c === escape) {
        this.pos = Math.min(this.pos + 2, this.line.length);
        continue;
      }
      this.pos++;
      if (c === quote) return true;
    }
    return false;
  }

  emit(token: string, from: number, to: number): void {
    this.tokens.push({ from: this.lineOffset + from, to: this.lineOffset + to, token });
  }
}
