// <Editor>/<Editor.Content>: creates the core editor once (SSR-safe: nothing
// touches the DOM until an effect runs, so renderToString only ever renders
// the static children shell) and mounts its single contenteditable root.
// Void blocks are portaled into the exact container `renderVoid` hands back
// (one container per id, created once by core and never
// recreated) -- see editor/void-portals.tsx.

export { EditorPlugin } from "./editor/plugin.js";
export type { EditorPluginProps } from "./editor/plugin.js";
export { Editor } from "./editor/editor-root.js";
export type { EditorProps } from "./editor/editor-root.js";
export { EditorContent } from "./editor/content.js";
export type { EditorContentProps } from "./editor/content.js";
