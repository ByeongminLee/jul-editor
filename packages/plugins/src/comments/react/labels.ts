export interface CommentLabels {
  addComment: string;
  title: string;
  empty: string;
  filterAll: string;
  filterOpen: string;
  filterResolved: string;
  detached: string;
  resolved: string;
  placeholderNew: string;
  placeholderReply: string;
  submit: string;
  reply: string;
  cancel: string;
  save: string;
  edit: string;
  delete: string;
  deleteThread: string;
  resolve: string;
  reopen: string;
  edited: string;
  createFailed: string;
}

export const EN_COMMENT_LABELS: CommentLabels = {
  addComment: "Add comment",
  title: "Comments",
  empty: "No comments yet. Select text and add one.",
  filterAll: "All",
  filterOpen: "Open",
  filterResolved: "Resolved",
  detached: "Original text was removed",
  resolved: "Resolved",
  placeholderNew: "Write a comment",
  placeholderReply: "Reply",
  submit: "Comment",
  reply: "Reply",
  cancel: "Cancel",
  save: "Save",
  edit: "Edit",
  delete: "Delete",
  deleteThread: "Delete thread",
  resolve: "Resolve",
  reopen: "Reopen",
  edited: "edited",
  createFailed: "Could not save the comment. Check the connection and try again.",
};

export const KO_COMMENT_LABELS: CommentLabels = {
  addComment: "댓글 추가",
  title: "댓글",
  empty: "댓글이 없어요. 글을 선택해서 추가하세요.",
  filterAll: "전체",
  filterOpen: "열림",
  filterResolved: "해결됨",
  detached: "원래 글이 삭제됐어요.",
  resolved: "해결됨",
  placeholderNew: "댓글을 작성하세요.",
  placeholderReply: "답글을 작성하세요.",
  submit: "댓글",
  reply: "답글",
  cancel: "취소",
  save: "저장",
  edit: "수정",
  delete: "삭제",
  deleteThread: "스레드 삭제",
  resolve: "해결",
  reopen: "다시 열기",
  edited: "수정됨",
  createFailed: "댓글을 저장하지 못했어요. 연결을 확인하고 다시 시도하세요.",
};
