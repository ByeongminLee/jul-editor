# Changelog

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
