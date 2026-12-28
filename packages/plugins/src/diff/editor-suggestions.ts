// In-editor suggestion mode: shows a proposed change set directly inside the LIVE editor using
// core's view-only range / widget decorations (`editor.setDecorations`), and resolves each change
// with a transaction (one undo step). The model never contains the markup, so nothing leaks into
// saving, collaboration or export. Framework-agnostic; the React hook lives in
// use-editor-suggestions.ts and SuggestionView (read-only review panel) is unchanged.
//
// Perspective (which document the editor holds):
//   "base" (default)  the editor holds the user's current text and `proposed` is the suggestion.
//                     Insertions are ghost widgets (highlighted text that is not in the document),
//                     deletions are highlighted ranges over real text with strike-through.
//                     accept = apply the change to the editor; reject = drop it from `proposed`.
//   "proposed"        the editor already holds the suggested text (an AI wrote into it) and the doc
//                     passed in is the ORIGINAL to compare against. Insertions are highlighted
//                     ranges over real text, deletions are strike-through widgets.
//                     accept = the original absorbs the change; reject = revert it in the editor.
// Either way every decision is `applyDecisions` + `reconcileDoc`, so id-matched blocks keep their
// identity, selection and undo history.
//
// Controls: ONE small floating toolbar (check / x icon buttons, role=toolbar) per change, shown while
// the pointer is over a change or the caret is inside it, like Tiptap's suggestion bubble. It lives
// outside the contenteditable (position: fixed in <body>), so it never touches the model or the
// selection. Keyboard: Alt+Shift+A accepts and Alt+Shift+R rejects the change under the caret;
// Escape hides the control. Deleted text is struck through, inserted text underlined (green).
//
// Limits (documented, not hidden): an inserted block while perspective is "base" (or a deleted
// block in "proposed") is not in the editor, so it is previewed as a ghost line widget anchored at
// the end of the nearest preceding block; void blocks have no text to decorate and only get their
// controls. Mark-only changes (`format`) get a range class, their old marks are not drawn.

export { DEFAULT_EDITOR_SUGGESTION_LABELS, SUGGESTION_CLASSES, SUGGESTION_CSS } from "./editor-suggestions/labels-css.js";
export type { EditorSuggestionLabels } from "./editor-suggestions/labels-css.js";
export type { EditorSuggestions, EditorSuggestionsOptions } from "./editor-suggestions/types.js";
export { createEditorSuggestions } from "./editor-suggestions/create.js";
