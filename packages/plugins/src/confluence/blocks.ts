// Server-safe entry for the Confluence-style specs: block specs, chip helpers and slash items. No React and no
// DOM, so a server can register these types with core's createRegistry (blocks) and read/write the
// same JSON, HTML and Markdown the editor produces. The views (renderers) live in the main entry.
export { childPagesBlock, childPagesSlashItem, readChildPagesDepth, CHILD_PAGE_DEPTHS } from "./child-pages.js";
export type { ChildPageItem, ChildPagesAdapter, ChildPageDepth } from "./child-pages.js";
export { pageIncludeBlock, pageIncludeSlashItem, readPageId, PAGE_ID_PATTERN } from "./page-include.js";
export type { PageIncludeAdapter, PageIncludeResult } from "./page-include.js";
export { decisionBlock, decisionSlashItems } from "./decision.js";
export { statusChip, dateChip, formatDateLabel, parseIsoDate, chipOf, isStatusId, STATUS_IDS, STATUS_KIND, DATE_KIND, statusSlashItems, dateSlashItem } from "./chips.js";
export type { StatusId, ChipLocale } from "./chips.js";
import { childPagesBlock } from "./child-pages.js";
import { pageIncludeBlock } from "./page-include.js";
import { decisionBlock } from "./decision.js";

/** Every block spec of this package, for `createRegistry({ blocks: [...coreBlocks, ...confluenceBlocks] })`. */
export const confluenceBlocks = [childPagesBlock, pageIncludeBlock, decisionBlock];
