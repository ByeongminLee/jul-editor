import type { Registry } from "../../model/schema.js";
import type { Block } from "../../model/types.js";
import type { DecorationSet } from "../inline-decorations.js";

export type RenderVoidFn = (block: Block, container: HTMLElement) => (() => void) | void;

export interface BlockEls {
  wrapper: HTMLElement;
  content?: HTMLElement;
  children?: HTMLElement;
  voidEl?: HTMLElement;
  voidDestroy?: () => void;
  /** a non-void block's "decorated" sibling container next to `content`
   * -- see view/decorations.ts. */
  decorationEl?: HTMLElement;
  decorationDestroy?: () => void;
  /** The exact Inline[] reference last rendered into `content` -- identity
   * equality with a BlockRecord's (immutable) content array is a free "this
   * block didn't change" check across an entire commitPatch path-copy tree. */
  lastContent?: Block["content"];
  runNodes?: (Text | HTMLElement)[];
  /** The exact childIds array reference last used to render `children`'s
   * contents -- identity equality is a free "this block's own child LIST
   * didn't change" check, same idea as `lastContent` but for
   * structure (insert/remove/move) instead of text. */
  lastChildIds?: readonly string[];
  lastTableHeaderRow?: string | null;
  /** The table's placement key last rendered (see columnInfo). A change re-walks the cells. */
  lastPlacement?: number[];
  listDomId?: string;
  /** Attribute names last written from BlockSpec.wrapperAttrs, so a name that
   * disappears from the next result is removed again (core never removes an attr it did not write). */
  wrapperAttrNames?: Set<string>;
  /** The merged decoration list (identity) currently reflected in `content`, and whether
   * decoration DOM (split text nodes, wrapper spans, widgets) is present -- see inline-decorations.ts. */
  decoApplied?: readonly unknown[];
  decoDOM?: boolean;
}

export interface ViewRenderCtx {
  registry: Registry;
  renderVoid?: RenderVoidFn;
  blockEls: Map<string, BlockEls>;
  /** True while `id` is the block actively under IME composition -- render
   * must not touch its DOM at all (it would cancel composition). */
  isComposing(id: string): boolean;
  /** Block ids to force-rebuild this pass, bypassing every "already matches"
   * shortcut -- set by the MutationObserver's structural-mutation revert
   * (index.ts), where the DOM can no longer be trusted. */
  forceIds?: ReadonlySet<string>;
  /** True only during `renderChanged`'s commit-driven partial pass:
   * gates renderBlock's children recursion on `lastChildIds` identity
   * instead of always recursing. Unset/false for a full `renderAll` walk
   * (setDoc/undo-of-large-ops/mutation-revert), which always recurses,
   * matching the original behavior exactly. */
  partial?: boolean;
  /** `store.rootIds` reference as of the last render pass -- lets
   * `renderChanged` detect a root-level structural change (insert/remove/
   * move of a top-level block) the same way `lastChildIds` does for a
   * non-root parent, since the root itself has no block id/BlockEls of its
   * own to hang that field on. */
  lastRootIds?: readonly string[];
  listIdPrefix?: string;
  /** a text block's placeholder (Notion-style "Type '/' for commands"),
   * resolved per block when set. Written as `data-placeholder` on the
   * block's own content element -- a host's CSS decides when/how to show it
   * (see EMPTY_ATTR/FOCUSED_ATTR's own doc comments for the recipe). */
  placeholder?: string | ((block: Block) => string);
  /** the id `applyFocusedAttr` last marked FOCUSED_ATTR on (or null) --
   * internal bookkeeping, set only by that function. */
  focusedId?: string | null;
  /** View-only inline decorations (view/inline-decorations.ts), set via View.setDecorations. */
  decorations?: DecorationSet;
}
