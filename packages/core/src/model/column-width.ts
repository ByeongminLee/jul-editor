// Column width reading rule. The ONE function that decides what width a
// column has: store reads (render, the resize handle), HTML/Markdown export and
// HTML import all go through here. A column's width is the `width` of the
// topmost cell that spans only that column and carries one. Pure over a grid
// of cells, so it works on a Store grid and on a plain Block tree alike.

export interface WidthCell {
  cellId: string;
  colspan: number;
  width?: number;
}

/** A table's rows x cols grid; a null or missing entry is a hole or a covered position with no cell of its own. */
export type WidthGrid<T extends WidthCell = WidthCell> = readonly (readonly (T | null | undefined)[])[];

/** The single-column cells of grid column `col`, topmost first, each cell once. */
export function singleColumnCells<T extends WidthCell>(grid: WidthGrid<T>, col: number): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const row of grid) {
    const g = row[col];
    if (!g || g.colspan !== 1 || seen.has(g.cellId)) continue;
    seen.add(g.cellId);
    out.push(g);
  }
  return out;
}

/** The cell that provides column `col`'s width, or null when no single-column cell of it has one. */
export function columnWidthHolder<T extends WidthCell>(grid: WidthGrid<T>, col: number): T | null {
  return singleColumnCells(grid, col).find((g) => g.width !== undefined) ?? null;
}

/** Column widths (px) by grid column. null = automatic layout. */
export function columnWidths(grid: WidthGrid): (number | null)[] {
  const cols = grid.reduce((m, row) => Math.max(m, row.length), 0);
  return Array.from({ length: cols }, (_, c) => columnWidthHolder(grid, c)?.width ?? null);
}
