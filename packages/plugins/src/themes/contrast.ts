// WCAG 2.x relative luminance and contrast ratio for #rrggbb colors.

const channel = (value: number): number => {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** Expands a #rgb or #rrggbb color to #rrggbb. Any other value throws a TypeError naming `where`. */
export function expandHex(hex: string, where = "color"): string {
  if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) {
    throw new TypeError(`${where} must be a #rgb or #rrggbb hex color, got ${JSON.stringify(hex)}`);
  }
  return hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : hex;
}

/** Relative luminance (0 for black, 1 for white) of a #rgb or #rrggbb color. */
export function relativeLuminance(hex: string): number {
  const n = parseInt(expandHex(hex).slice(1), 16);
  const r = channel((n >> 16) & 0xff);
  const g = channel((n >> 8) & 0xff);
  const b = channel(n & 0xff);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #rrggbb colors, from 1 to 21, symmetric in its arguments. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}
