// "@jul-editor/plugins/comments/server": what a host server needs to anchor comment threads.
// No React and no DOM. The host calls commentMarkOps on its own copy of the document and
// relays the ops to readers (editor.applyRemote). The author in a createThread call comes from
// the client: the host must take the author from its session and ignore the one sent.

export { commentAnchorOfSelection, withoutComments, commentMark, COMMENT_MARK, findCommentRanges, quoteOfRanges, threadIdOf, commentMarkOps, removeCommentMarkOps, MAX_ANCHOR_RANGES } from "./mark.js";
export type { SetMarkOp } from "./mark.js";
export type { CommentAnchor, CommentAuthor, CommentThread, Comment, NewThreadInput, ThreadRange, CommentChange } from "./types.js";
