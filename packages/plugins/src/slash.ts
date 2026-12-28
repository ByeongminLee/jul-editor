// Data-only slash menu item definitions for the slash menu to consume (this
// package doesn't build the menu itself -- the react package owns the trigger/UI). `create()`
// returns a full `Block` (own fresh id via @jul-editor/core's `newId`), matching
// `Editor`/`Transaction.insertBlock(block: Block)`'s signature.
import type { Block } from "@jul-editor/core";
import { chartSlashItem } from "./chart";
import { diagramSlashItem } from "./diagram";
import { dataTableSlashItem } from "./table";
import { pageBreakSlashItem } from "./pages/page-break.js";
import { linkSlashItems } from "./links";
import { calloutSlashItem } from "./callout/block.js";
import { toggleSlashItem } from "./toggle/block.js";
import { tocSlashItem } from "./toc/block.js";
import { columnsSlashItems } from "./columns/block.js";

export interface SlashItem {
  /** Distinguishes items that insert the same block type. Stable key a host uses to override this item's title or keywords (see `localizeSlashItems`). */
  id: string;
  /** The block type this item inserts -- must match a key of `pluginRenderers`. */
  type: string;
  title: string;
  /** Includes Korean synonyms so a Korean IME query still matches. */
  keywords: string[];
  /** Creates a new block with localized sample content where available. */
  create: (locale?: "en" | "ko") => Block;
  /** `@jul-editor/react` label key that localizes `title` (e.g. "slashChart"). */
  labelKey?: string;
}

export const pluginSlashItems: SlashItem[] = [
  chartSlashItem,
  diagramSlashItem,
  dataTableSlashItem,
  pageBreakSlashItem,
  ...linkSlashItems,
  calloutSlashItem,
  toggleSlashItem,
  tocSlashItem,
  ...columnsSlashItems,
];
