// @jul-editor/plugins: Confluence-style blocks and chips.
//   - status and date chips: mention-kind inlines (chips.ts). Mount <ChipEditorHost> inside <Editor> for the popover.
//   - child pages and page include: void blocks. The host supplies the data through adapters, so the
//     renderers come from createConfluenceRenderers({...}) (memoize the result; a new object remounts views).
//   - decision: a decorated block with a decided toggle (decision.ts, decision-view.tsx).
// Specs (chips, blocks, slash items) import without React: use "@jul-editor/plugins/confluence/blocks" on a server (blocks.ts).
import { createElement } from "react";
import type { ComponentType } from "react";
import type { PluginViewProps } from "../view-props.js";
import { childPagesBlock, childPagesSlashItem } from "./child-pages.js";
import type { ChildPagesAdapter } from "./child-pages.js";
import { ChildPagesView } from "./child-pages-view.js";
import { pageIncludeBlock, pageIncludeSlashItem } from "./page-include.js";
import type { PageIncludeAdapter } from "./page-include.js";
import { PageIncludeView } from "./page-include-view.js";
import { decisionBlock, decisionSlashItems } from "./decision.js";
import { DecisionView } from "./decision-view.js";
import { dateSlashItem, statusSlashItems } from "./chips.js";
import { localizeSlashItems } from "../slash-titles.js";
import type { SlashOverride } from "../slash-titles.js";
import type { SlashItem } from "../slash.js";
import type { SlashLocale } from "../slash-titles.js";

export * from "./chips.js";
export { ChipEditorHost } from "./chips-view.js";
export type { ChipEditorHostProps } from "./chips-view.js";
export * from "./child-pages.js";
export { ChildPagesView, safeHref } from "./child-pages-view.js";
export type { ChildPagesViewProps } from "./child-pages-view.js";
export * from "./page-include.js";
export { PageIncludeView } from "./page-include-view.js";
export type { PageIncludeViewProps } from "./page-include-view.js";
export * from "./decision.js";
export { DecisionView } from "./decision-view.js";
export { CONFLUENCE_CSS } from "./confluence-css.js";
export { localizeSlashItems, SLASH_TITLES } from "../slash-titles.js";
export type { SlashOverride } from "../slash-titles.js";
export type { SlashLocale } from "../slash-titles.js";

export interface ConfluenceAdapters {
  childPages?: ChildPagesAdapter;
  pageInclude?: PageIncludeAdapter;
  /** Id of the page being edited; an include of this page is refused without a request. */
  currentPageId?: string;
}

/** Renderers for the adapter-backed blocks. Pass the result to `<Editor renderers>` or spread into the plugin. */
export function createConfluenceRenderers(adapters: ConfluenceAdapters): Record<string, ComponentType<PluginViewProps>> {
  const out: Record<string, ComponentType<PluginViewProps>> = { decision: DecisionView };
  if (adapters.childPages) {
    const adapter = adapters.childPages;
    out["child-pages"] = (props) => createElement(ChildPagesView, { ...props, adapter });
  }
  if (adapters.pageInclude) {
    const adapter = adapters.pageInclude;
    const currentPageId = adapters.currentPageId;
    out["page-include"] = (props) => createElement(PageIncludeView, { ...props, adapter, currentPageId });
  }
  return out;
}

/** Specs, slash items and the static decision renderer. Add `createConfluenceRenderers` for the two adapter blocks. */
export const confluencePlugin = {
  blocks: [childPagesBlock, pageIncludeBlock, decisionBlock],
  renderers: { decision: DecisionView },
  slashItems: confluenceSlashItemList("en"),
};

function confluenceSlashItemList(locale: SlashLocale): Array<SlashItem & { id?: string }> {
  return [...statusSlashItems(locale), dateSlashItem(locale), childPagesSlashItem, pageIncludeSlashItem, ...decisionSlashItems];
}

/** The slash items with titles in `locale` (chip labels too). `overrides` is keyed by item id, e.g. "status-done". */
export function confluenceSlashItems(locale: SlashLocale = "en", overrides?: Record<string, SlashOverride>) {
  return localizeSlashItems(confluenceSlashItemList(locale), locale, overrides);
}
