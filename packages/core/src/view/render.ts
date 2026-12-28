// Store -> DOM. Wrapper/content/children/void containers are created once per
// block id and never replaced afterwards; re-render targets
// only a text block's `data-jul-editor-content` children, or repositions existing
// wrapper elements inside a `data-jul-editor-children` container.

export { renderBlock } from "./render/render-block.js";
export { renderChildren, renderAll, renderChanged } from "./render/render-tree.js";
export type { RenderVoidFn, BlockEls, ViewRenderCtx } from "./render/types.js";
export { applyFocusedAttr, blockWrapperAttrs, isVoidSpec } from "./render/wrapper-attrs.js";
