// Character classes for the hand-written line lexers. Each predicate takes a
// single UTF-16 code unit string ("" never matches).

export function isDigit(c: string): boolean {
  return c.length === 1 && c >= "0" && c <= "9";
}

export function isSpace(c: string): boolean {
  return c === " " || c === "\t" || c === "\r" || c === "\n" || c === "\f" || c === "\v";
}

export function isIdentStart(c: string): boolean {
  if (c.length !== 1) return false;
  const code = c.charCodeAt(0);
  if (code < 128) return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code === 36;
  return /\p{L}/u.test(c);
}

export function isIdentPart(c: string): boolean {
  if (c.length !== 1) return false;
  const code = c.charCodeAt(0);
  if (code < 128) return isIdentStart(c) || (code >= 48 && code <= 57);
  return /\p{L}|\p{N}/u.test(c);
}
