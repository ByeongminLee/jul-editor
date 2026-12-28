// Splits text into tokens. Tokens always join back to the input unchanged.

const WORD_OR_OTHER = /[\p{L}\p{M}\p{N}_]+|[^\S\n]+|\n|[\s\S]/gu;

/** One token per code point (a surrogate pair is never split). */
export function tokenizeChars(s: string): string[] {
  return Array.from(s);
}

/**
 * Word runs (letters, marks, digits, underscore), whitespace runs (no newline),
 * each newline alone, and any other code point alone.
 */
export function tokenizeWords(s: string): string[] {
  return s.match(WORD_OR_OTHER) ?? [];
}
