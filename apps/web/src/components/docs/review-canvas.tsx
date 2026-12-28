import { useState } from "react";
import type { Doc } from "@jul-editor/core";
import { Editor, useEditor } from "@jul-editor/react";
import { createMemoryHub, useCollaboration, type CollabUser, type MemoryTransport } from "@jul-editor/plugins/collaboration";
import { AddCommentButton, commentMark, CommentsPanel, createMemoryCommentAdapter, EditorCommentsProvider } from "@jul-editor/plugins/comments";
import { DiffStyles, SuggestionView } from "@jul-editor/plugins/diff";
import "../../styles/docs-review.css";

type Locale = "en" | "ko";
const mina = { id: "mina", name: "Mina", color: "#8064ba" };
const jun = { id: "jun", name: "Jun", color: "#287d75" };
const paragraph = (text: string): Doc => ({ version: 1, blocks: [{ id: "plan", type: "paragraph", props: {}, content: [{ type: "text", text }] }] });
const contentClass = "editor-content editor-content-compact docs-demo-content";

function Participant({ user, transport, locale }: { user: CollabUser; transport: MemoryTransport; locale: Locale }) {
  const { status } = useCollaboration(useEditor(), { transport, user, docId: "shared-draft", clientId: user.id });
  const ko = locale === "ko";
  const statusText = { connected: ko ? "접속 중" : "Online", connecting: ko ? "연결 중" : "Connecting", syncing: ko ? "동기화 중" : "Syncing", disconnected: ko ? "연결 끊김" : "Offline" };
  return <>
    <div className="docs-participant"><span className="docs-avatar" style={{ backgroundColor: user.color }}>{user.name[0]}</span><strong>{user.name}</strong><small role="status">{statusText[status]}</small></div>
    <Editor.Content className={contentClass} />
  </>;
}

export function CollaborationCanvas({ locale }: { locale: Locale }) {
  const [transports] = useState(() => {
    const hub = createMemoryHub();
    return [hub.createTransport(), hub.createTransport()] as const;
  });
  const ko = locale === "ko";
  const doc = paragraph(ko ? "금요일에 초안을 공유할 예정입니다." : "We will share the draft on Friday.");
  return <div className="docs-live docs-collaboration">
    <div className="docs-live-head"><strong>{ko ? "공유 초안" : "Shared draft"}</strong></div>
    <div className="docs-participants">{[mina, jun].map((user, i) => <section key={user.id} aria-label={user.name}>
      <Editor defaultValue={doc} locale={locale} className="editor-instance"><Participant transport={transports[i]!} user={user} locale={locale} /></Editor>
    </section>)}</div>
  </div>;
}

export function CommentsCanvas({ locale }: { locale: Locale }) {
  const [adapter] = useState(createMemoryCommentAdapter);
  const ko = locale === "ko";
  return <div className="docs-live docs-comment-example"><Editor defaultValue={paragraph(ko ? "금요일에 배포할 예정입니다. 배포 일정을 검토해 주세요." : "We plan to ship on Friday. Please review the release date.")} locale={locale} className="editor-instance">
    <Editor.Plugin marks={[commentMark]} />
    <EditorCommentsProvider adapter={adapter} author={mina} locale={locale}>
      <div className="docs-live-head"><strong>{ko ? "배포 일정 검토" : "Release review"}</strong><AddCommentButton /></div>
      <Editor.Content className={contentClass} /><CommentsPanel />
    </EditorCommentsProvider>
  </Editor></div>;
}

export function SuggestionsCanvas({ locale }: { locale: Locale }) {
  const ko = locale === "ko";
  const [base] = useState(() => paragraph(ko ? "금요일에 초안을 공유합니다." : "Share the draft on Friday."));
  const [proposed] = useState(() => paragraph(ko ? "목요일에 최종본을 공유합니다." : "Share the final copy on Thursday."));
  return <div className="docs-live docs-suggestions-example"><DiffStyles /><SuggestionView base={base} proposed={proposed} labels={ko ? {
    accept: "수락", reject: "거절", undo: "되돌리기", acceptAll: "모두 수락", rejectAll: "모두 거절", pending: (n) => `검토 대기 ${n}건`, noChanges: "제안 없음",
  } : undefined} /></div>;
}
