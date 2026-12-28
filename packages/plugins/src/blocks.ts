// Server-safe entry: every block spec this package offers, with no React and no DOM in its module graph.
// Use it on a server (or in any node process) to register the types and validate or convert documents:
//   import { pluginBlocks } from "@jul-editor/plugins/blocks";
//   const registry = createRegistry({ blocks: [...coreBlocks, ...pluginBlocks], inlines: coreInlines, marks: coreMarks });
// Core builtins (chart, diagram, dataTable, embed, image, ...) are already in coreBlocks; they are not repeated here.
// Views, slash items and CSS live in the main entry and the subpaths.
import type { BlockSpec } from "@jul-editor/core";
import { calloutBlock } from "./callout/block.js";
import { toggleBlock } from "./toggle/block.js";
import { tocBlock } from "./toc/block.js";
import { columnBlock, columnsBlock } from "./columns/block.js";
import { createLinkBlocks } from "./links/blocks.js";
import type { IframePolicy } from "./links/iframe.js";
import { codeWorkspaceBlock } from "./code-workspace/block.js";
import { pageBreak } from "./pages/page-break.js";
import { confluenceBlocks } from "./confluence/blocks.js";

export { calloutBlock, toggleBlock, tocBlock, columnBlock, columnsBlock, createLinkBlocks, codeWorkspaceBlock, pageBreak };
export { childPagesBlock, pageIncludeBlock, decisionBlock, confluenceBlocks } from "./confluence/blocks.js";
export type { IframePolicy };

/** Every plugin block spec. `createLinkBlocks()` is called with an empty policy here; a host that needs its own
 * iframe allowlist calls createLinkBlocks(policy) itself and builds the list the same way. */
export const pluginBlocks: BlockSpec[] = [
  calloutBlock,
  toggleBlock,
  tocBlock,
  columnBlock,
  columnsBlock,
  ...createLinkBlocks(),
  codeWorkspaceBlock,
  pageBreak,
  ...confluenceBlocks,
];
