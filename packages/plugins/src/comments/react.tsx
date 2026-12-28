"use client";

// React layer over the comments controller. Everything visual is overridable:
//  - `classNames` slots on each component (host CSS / Tailwind), and
//  - CSS variables with defaults (--jul-editor-comment-*), set on any ancestor.
// Components read the controller from <CommentsProvider>; none touch the network.

export { EN_COMMENT_LABELS, KO_COMMENT_LABELS } from "./react/labels.js";
export type { CommentLabels } from "./react/labels.js";
export { CommentsProvider, EditorCommentsProvider, useComments } from "./react/context.js";
export type { CommentsProviderProps } from "./react/context.js";
export { CommentStyles } from "./react/styles.js";
export { AddCommentButton } from "./react/add-button.js";
export type { AddCommentButtonProps } from "./react/add-button.js";
export { CommentsPanel } from "./react/panel.js";
export type { CommentsClassNames, CommentsPanelProps } from "./react/panel.js";
