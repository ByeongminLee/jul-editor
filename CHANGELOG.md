# Changelog

## Unreleased

New

- `@jul-editor/plugins/highlights` colors code blocks without another package. `createJulHighlighter` reads JavaScript, TypeScript, JSX, HTML, CSS, JSON, Markdown, Python, SQL, YAML and shell code, and re-reads only the lines that changed.
- `@jul-editor/plugins/themes` has color themes for code, each in light and dark. One is made for color-blind readers.
- `@jul-editor/plugins/stream` shows Markdown while it is still arriving. `StreamingMarkdownView` keeps finished blocks still and completes an unfinished one.
- Table rows can have a height, kept in JSON and HTML. `Editor.View` takes `orderedListStart`, and a `Highlighter` gets a `key` per code block and a `release` call.
- Commands `setMark`, `unsetMark`, `setTextAlign` and `setLink` set or clear formatting on a selection, on selected cells, or for the next typed text. `editor.openSuggestion("/")` opens a menu from a button.
- `Editor.View` takes `highlighter` and `labels`, and list and checkbox items are announced as such. `SharedRenderers` types one renderer map for the editor and the view.
- `validateDoc` accepts any value and reports problems instead of throwing. `{ strict: true }` also reports unknown types and unsafe addresses.
- `withResolvedMentionLabels(doc)` prepares an export with the names on screen. `editor.registerPasteUrlInterceptor` handles pasted addresses for one editor. `canMergeCells` tells whether a selection can merge.
- Collaboration: `onClose` on the WebSocket transport, and `applyPinned`, `settle` for a custom server. Comments: `commentAnchorOfSelection`, `withoutComments`.
- Table of contents follows current mention names. `MentionMenu` reports `failedKinds`. The link popover can insert a link with its own text.

Fixed

- Undo no longer splits an emoji, brings back a link address that a collaborator changed, or leaves a table with a row that is too wide. It stays fast in long text.
- A mention that the reader may not see stays hidden when its block turns into code, and its name goes at once when access ends.
- A comment can cover any number of blocks, and an edit that is over the size limit is handed back to the app instead of staying on one screen only.
- Pasting cells over a table with merged cells keeps column widths and row heights, and splits only the merges in the way and adds the rows and columns it needs.
- Text: undo of a change to a code block brings formatting back, a change of color can be undone when the mark was stored in an old shape, and a pasted plain text stays plain.
- Collaboration: a block type change keeps its children and text, several edits in one block are sent as small edits, an emoji is not split, and a batch refused by the server is not lost silently.
- Plain paste over selected cells fills them. A line such as `[INFO]: started` is kept as text.
- Tables: Tab in a table with merged cells adds a correct row, a merge button is on only when the merge works, and a column resize that became stale is dropped.
- Menus: a result of an older query cannot be picked, and a failed search runs again.
- Images can be resized with the keyboard, and embedded pictures show in the read-only view. Read-only media hides its editing controls.
- The drag handle stays while its menu is open, and a click no longer counts as a move.
- Status and date chips open with the keyboard and change the right chip when two are adjacent.
- Column widths leave room for the gap, and stacked columns on a narrow screen use the full width.
- Unsafe addresses are dropped when exporting Markdown. Markdown with many brackets or marks no longer takes seconds to read.

Changed

- Document comparison uses its own comparison code, so `fast-diff` is no longer installed.
- Charts, callouts and the code workspace follow the light or dark color scheme of the page.
- `useEditorState` runs again when its selector changes. Return a stable value, or pass `isEqual`, if an effect depends on it.
- Mention names are cached per kind. Call `invalidateMentions()` when the signed-in user changes.
- Built-in Korean copy uses one polite style. Chart, chip and code workspace defaults can be restyled without `!important`.
- Table resize handles are labelled with the column number.
- The default chart grid color suits light and dark pages.

## 0.3.0-alpha.4

- Collaboration: turning a line of text into a block without content (a pasted video or file link) no longer loses both.

## 0.3.0-alpha.3

- `Editor.SlashMenu` takes `startOfLine={false}` to open after a space inside a line too.
- A status or date chip picked from the slash menu goes into the line, and into table cells, instead of a new paragraph.

## 0.3.0-alpha.2

- `EditorView` draws the same blocks as the editor (checked boxes, callouts, decisions, table cells) and takes `marks`, `inlines` and `mentionKinds`.
- The read-only renderer of a `decorated` block now gets `decoration: true` instead of `children`.
- `attachmentBlock` is available from `@jul-editor/core`, without React.
- Dropping below the last block moves the dragged block to the end of the document.

## 0.3.0-alpha.1

Not published to npm.

- Packages load from CommonJS (`require`) as well as ESM, so a NestJS server can use the model, ops and collaboration server.
- Collaboration: an authority that runs on a server, exactly-once batches across restarts, reconnection, and a `setMark` op.
- Undo works on the document on screen: an edit is taken back without touching what a collaborator wrote.
- Read-only mode for the live editor, and comments from readers whose mark the server applies.
- Tables: row numbers, cell colours, sticky header row and column, merged cells laid out as on export, copy as plain text and HTML.
- New blocks for status, dates and other page elements; host-defined mention kinds with names resolved on open.

## 0.2.0

- Improve structural editing, history, selections, keyboard controls, and editor menus.
- Fix image uploads, source format round trips, DOCX images, and code workspace editing.
- Add the JulEditor agent skill plugin and npm installation documentation.
- Improve localized documentation, responsive navigation, and performance measurements.

## 0.1.0

- Initial open-source release of JulEditor, its React components, optional plugins, and playground.
