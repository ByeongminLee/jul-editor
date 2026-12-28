/** Marks editor-owned UI rendered outside the editable root (drag handle, toolbar, menus, portals): focus moving into it, or into its descendants, keeps a block selection. */
export const KEEP_SELECTION_ATTRIBUTE = "data-jul-editor-keep-selection";

export const DELETE_TYPES = new Set([
  "deleteContentBackward",
  "deleteWordBackward",
  "deleteSoftLineBackward",
  "deleteHardLineBackward",
  "deleteContentForward",
  "deleteWordForward",
  "deleteByCut", // just delete here, clipboard data itself is handled in clipboard.ts
]);
export const BACKWARD_TYPES = new Set(["deleteContentBackward", "deleteWordBackward", "deleteSoftLineBackward", "deleteHardLineBackward"]);
// A plain (non-word/line) delete's own getTargetRanges() is often NOT what we
// want here: Chromium reports a range spanning from the end of the PREVIOUS
// block into the start of the current one for a simple Backspace-at-offset-0
// (it has no concept of our block divs, only one flat editable region), which
// would skip our own block-boundary rules (convert-to-paragraph, select an
// adjacent void) entirely. deleteWord*/deleteSoftLineBackward still prefer
// getTargetRanges since we WANT the browser's word/line
// boundary math there; these three use the real, always-single-block-when-
// collapsed DOM selection instead.
export const PREFER_DOM_SELECTION_TYPES = new Set(["deleteContentBackward", "deleteContentForward", "deleteByCut"]);
export const LIST_ITEM_TYPES = new Set(["bulletListItem", "orderedListItem", "todoListItem"]);
// Notion behavior: Backspace at offset 0 on one of these converts to a plain
export const CONVERT_TO_PARAGRAPH_ON_BACKSPACE = new Set(["heading", "quote", "bulletListItem", "orderedListItem", "todoListItem"]);
