import { columnsBlocks, columnsSlashItems } from "./block.js";
import { ColumnView } from "./column-view.js";

export { columnsBlock, columnBlock, columnsBlocks, columnsSlashItems, createColumnsBlock, addColumn, removeColumn, unwrapColumns, MIN_COLUMNS, MAX_COLUMNS } from "./block.js";
export { COLUMNS_CSS } from "./columns-css.js";
export { ColumnView, columnFlex } from "./column-view.js";
export type { ColumnViewProps } from "./column-view.js";
export { effectiveWidths, resizeAt, MIN_COLUMN_WIDTH } from "./widths.js";
export { columnWidthOf, setColumnWidths } from "./block.js";

/** Spread into `<Editor.Plugin {...columnsPlugin} />`. Structure in block.ts (React-free); the divider is a renderer. */
export const columnsPlugin = {
  blocks: columnsBlocks,
  renderers: { column: ColumnView },
  slashItems: columnsSlashItems,
};
