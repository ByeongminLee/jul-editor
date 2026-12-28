// Column width math (pure, no DOM). Widths are percentages that sum to 100. A column without a stored
// `width` (every column of an old document) takes an equal share, so old documents open unchanged.
// Dragging the divider between column i-1 and column i moves width between those two only; neither
// side may fall below MIN_COLUMN_WIDTH.
export const MIN_COLUMN_WIDTH = 10;

/** Effective widths for `stored` (undefined = unset). Same rule as the CSS (column-view.tsx columnFlex): a stored
 * width is a fixed share, and unset columns split what is left (at least MIN_COLUMN_WIDTH each). When nothing
 * is stored, every column is equal. The result always sums to 100. */
export function effectiveWidths(stored: Array<number | undefined>): number[] {
  const n = stored.length;
  if (n === 0) return [];
  const valid = stored.map((w) => (typeof w === "number" && Number.isFinite(w) && w > 0 ? w : undefined));
  if (valid.every((w) => w === undefined)) return stored.map(() => round1(100 / n));
  const sum = valid.reduce<number>((acc, w) => acc + (w ?? 0), 0);
  const unset = valid.filter((w) => w === undefined).length;
  const share = unset ? Math.max(100 - sum, MIN_COLUMN_WIDTH * unset) / unset : 0;
  const raw = valid.map((w) => w ?? share);
  const total = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => round1((w / total) * 100));
}

/** Moves `deltaPct` between column i-1 and column i, clamped so both keep MIN_COLUMN_WIDTH. */
export function resizeAt(widths: number[], index: number, deltaPct: number): number[] {
  if (index <= 0 || index >= widths.length) return widths;
  const left = widths[index - 1]!;
  const right = widths[index]!;
  const lo = MIN_COLUMN_WIDTH - left;
  const hi = right - MIN_COLUMN_WIDTH;
  if (lo > hi) return widths;
  const d = Math.min(hi, Math.max(lo, deltaPct));
  const next = [...widths];
  next[index - 1] = round1(left + d);
  next[index] = round1(right - d);
  return next;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
