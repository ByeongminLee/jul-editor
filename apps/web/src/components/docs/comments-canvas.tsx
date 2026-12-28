import { useEffect, useState } from "react";
import type { Doc, Editor as CoreEditor } from "@jul-editor/core";
import { Editor, useEditor } from "@jul-editor/react";
import { AddCommentButton, CommentsPanel, CommentsProvider, commentMark, createMemoryCommentAdapter } from "@jul-editor/plugins/comments";
import type { CommentAdapter, CommentAuthor } from "@jul-editor/plugins/comments";
import { commentMarkOps, removeCommentMarkOps } from "@jul-editor/plugins/comments/server";

type Locale = "en" | "ko";

// The reader's session. The demo "server" takes the author from here and ignores the one the client sends.
const READER: CommentAuthor = { id: "reader-1", name: "Reader", color: "#2563eb" };

function readOnlyDoc(locale: Locale): Doc {
  const ko = locale === "ko";
  const para = (id: string, text: string) => ({ id, type: "paragraph" as const, props: {}, content: [{ type: "text" as const, text }] });
  return {
    version: 1,
    blocks: [
      para("comments-ro-1", ko ? "이 문서는 읽기 전용이에요. 읽는 사람도 댓글을 달 수 있어요." : "This document is read-only. Readers can still comment."),
      para("comments-ro-2", ko ? "문장을 선택하고 댓글 추가를 누르면 서버가 문장에 댓글 표시를 넣어요." : "Select a sentence and press Add comment. The server puts the highlight into the document."),
    ],
  };
}

/** The demo's "server": it stores the threads and, for each new thread, writes the comment mark
 * into the copy the reader sees, with the same helpers a host server would call. The mark arrives
 * through applyRemote, so it is not an undo step for the reader. */
function useDemoServer(editor: CoreEditor | null): CommentAdapter | null {
  const [adapter, setAdapter] = useState<CommentAdapter | null>(null);
  useEffect(() => {
    if (!editor) return;
    const threads = createMemoryCommentAdapter();
    const server: CommentAdapter = {
      ...threads,
      async createThread(input) {
        const thread = await threads.createThread({ ...input, author: READER });
        const ops = commentMarkOps(editor.getState().store, editor.getRegistry(), thread.anchor, thread.id);
        if (ops) editor.applyRemote(ops);
        return thread;
      },
      async deleteThread(threadId) {
        await threads.deleteThread(threadId);
        editor.applyRemote(removeCommentMarkOps(editor.getState().store, threadId));
      },
    };
    setAdapter(server);
    return () => setAdapter(null);
  }, [editor]);
  return adapter;
}

function ReaderComments({ locale }: { locale: Locale }) {
  const editor = useEditor();
  const adapter = useDemoServer(editor);
  if (!editor || !adapter) return null;
  return (
    <CommentsProvider editor={editor} adapter={adapter} author={READER} locale={locale} markMode="server">
      <AddCommentButton>{locale === "ko" ? "댓글 추가" : "Add comment"}</AddCommentButton>
      <CommentsPanel />
    </CommentsProvider>
  );
}

/** Read-only editor where readers add comments. The mark is written by the server, not the reader's editor. */
export function DocsCommentsReader({ locale }: { locale: Locale }) {
  return (
    <div className="docs-live docs-comments-reader">
      <Editor defaultValue={readOnlyDoc(locale)} readOnly locale={locale}>
        <Editor.Plugin marks={[commentMark]} />
        <Editor.Content />
        <ReaderComments locale={locale} />
      </Editor>
    </div>
  );
}
