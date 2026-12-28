import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { Editor as CoreEditor } from "@jul-editor/core";
import type { CommentsController, CommentsState, ThreadView } from "../controller.js";
import type { Comment, CommentAuthor } from "../types.js";
import type { CommentLabels } from "./labels.js";
import type { CommentsClassNames } from "./panel.js";
import { css } from "./styles.js";

function Avatar({ author }: { author: CommentAuthor }): ReactNode {
  const base: CSSProperties = { width: 22, height: 22, borderRadius: "50%", flex: "none", background: author.color ?? "#888", color: "#fff", fontSize: 11, display: "inline-flex", alignItems: "center", justifyContent: "center", overflow: "hidden" };
  return author.avatar ? <img src={author.avatar} alt="" style={base} /> : <span style={base} aria-hidden="true">{(author.name || "?").slice(0, 1).toUpperCase()}</span>;
}

export function Composer(props: { placeholder: string; submitLabel: string; cancelLabel?: string; initial?: string; autoFocus?: boolean; onSubmit(body: string): void; onCancel?(): void; classNames?: CommentsClassNames }): ReactNode {
  const [text, setText] = useState(props.initial ?? "");
  const cn = props.classNames ?? {};
  // no clearing here: each composer unmounts when its submit succeeds, and a failed draft keeps its text
  const submit = () => {
    if (!text.trim()) return;
    props.onSubmit(text);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <textarea
        className={cn.input}
        style={cn.input ? undefined : css.input}
        rows={2}
        value={text}
        autoFocus={props.autoFocus}
        placeholder={props.placeholder}
        aria-label={props.placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape") props.onCancel?.();
        }}
      />
      <div style={css.row}>
        <button type="button" className={cn.button} style={cn.button ? undefined : css.btn} disabled={!text.trim()} onClick={submit}>
          {props.submitLabel}
        </button>
        {props.onCancel ? (
          <button type="button" className={cn.button} style={cn.button ? undefined : css.btn} onClick={props.onCancel}>
            {props.cancelLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function CommentItem({ threadId, comment, controller, classNames, labels, formatTime }: { threadId: string; comment: Comment; controller: CommentsController; classNames?: CommentsClassNames; labels: CommentLabels; formatTime(ts: number): string }): ReactNode {
  const [editing, setEditing] = useState(false);
  const cn = classNames ?? {};
  return (
    <div className={cn.comment} data-comment-id={comment.id} style={{ display: "flex", gap: 8 }}>
      <Avatar author={comment.author} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={css.row}>
          <strong className={cn.author}>{comment.author.name}</strong>
          <span className={cn.meta} style={css.muted}>
            {formatTime(comment.createdAt)}
            {comment.editedAt ? ` (${labels.edited})` : ""}
          </span>
        </div>
        {editing ? (
          <Composer
            placeholder={labels.edit}
            submitLabel={labels.save}
            cancelLabel={labels.cancel}
            initial={comment.body}
            autoFocus
            classNames={cn}
            onSubmit={(b) => {
              void controller.editComment(threadId, comment.id, b);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <div className={cn.body} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {comment.body}
          </div>
        )}
        {!editing ? (
          <div className={cn.actions} style={css.row}>
            <button type="button" className={cn.button} style={cn.button ? undefined : css.btn} onClick={() => setEditing(true)}>
              {labels.edit}
            </button>
            <button type="button" className={cn.button} style={cn.button ? undefined : css.btn} onClick={() => void controller.deleteComment(threadId, comment.id)}>
              {labels.delete}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ThreadCard({ view, selected, controller, classNames, labels, formatTime, cardRef, style }: { view: ThreadView; selected: boolean; controller: CommentsController; classNames?: CommentsClassNames; labels: CommentLabels; formatTime(ts: number): string; cardRef?: (el: HTMLDivElement | null) => void; style?: CSSProperties }): ReactNode {
  const { thread } = view;
  const [replying, setReplying] = useState(false);
  const cn = classNames ?? {};
  const quote = thread.anchor.type === "text" ? thread.anchor.quote : null;
  return (
    <div
      ref={cardRef}
      role="group"
      aria-label={`${labels.title}: ${thread.comments[0]?.author.name ?? ""}`}
      className={[cn.card, selected ? cn.cardSelected : ""].filter(Boolean).join(" ") || undefined}
      style={{ ...(cn.card ? {} : css.card), ...(selected && !cn.cardSelected ? css.cardSelected : {}), ...style }}
      data-thread-id={thread.id}
      data-status={thread.status}
      data-detached={view.detached ? "" : undefined}
      data-selected={selected ? "" : undefined}
      onClick={() => controller.select(thread.id, { scroll: true })}
    >
      {quote ? (
        <div className={cn.quote} style={{ ...css.muted, borderLeft: "3px solid var(--jul-editor-comment-border,rgba(230,160,0,.7))", paddingLeft: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {quote}
        </div>
      ) : null}
      {view.detached || thread.status === "resolved" ? (
        <div style={css.row}>
          {view.detached ? <span className={cn.badge} style={css.muted} data-badge="detached">{labels.detached}</span> : null}
          {thread.status === "resolved" ? <span className={cn.badge} style={css.muted} data-badge="resolved">{labels.resolved}</span> : null}
        </div>
      ) : null}
      {thread.comments.map((c) => (
        <CommentItem key={c.id} threadId={thread.id} comment={c} controller={controller} classNames={cn} labels={labels} formatTime={formatTime} />
      ))}
      {replying ? (
        <Composer
          placeholder={labels.placeholderReply}
          submitLabel={labels.reply}
          cancelLabel={labels.cancel}
          autoFocus
          classNames={cn}
          onSubmit={(b) => {
            void controller.reply(thread.id, b);
            setReplying(false);
          }}
          onCancel={() => setReplying(false)}
        />
      ) : null}
      <div className={cn.actions} style={css.row} onClick={(e) => e.stopPropagation()}>
        {!replying ? (
          <button type="button" className={cn.button} style={cn.button ? undefined : css.btn} onClick={() => setReplying(true)}>
            {labels.reply}
          </button>
        ) : null}
        {thread.status === "open" ? (
          <button type="button" className={cn.button} style={cn.button ? undefined : css.btn} onClick={() => void controller.resolve(thread.id)}>
            {labels.resolve}
          </button>
        ) : (
          <button type="button" className={cn.button} style={cn.button ? undefined : css.btn} onClick={() => void controller.reopen(thread.id)}>
            {labels.reopen}
          </button>
        )}
        <button type="button" className={cn.button} style={cn.button ? undefined : css.btn} onClick={() => void controller.deleteThread(thread.id)}>
          {labels.deleteThread}
        </button>
      </div>
    </div>
  );
}

/** Y of each card's anchor relative to the panel, resolved against the doc's DOM. */
export function anchorTop(editor: CoreEditor, v: ThreadView | "draft", state: CommentsState, panel: HTMLElement): number | null {
  const root = editor.getRoot();
  let el: Element | null | undefined;
  if (v === "draft") {
    const d = state.draft;
    if (!d) return null;
    const bid = d.type === "block" ? d.blockId : d.selection.anchor.blockId;
    el = Array.from(root.querySelectorAll("[data-jul-editor-block]")).find((e) => e.getAttribute("data-id") === bid);
  } else if (v.thread.anchor.type === "block") {
    const bid = v.thread.anchor.blockId;
    el = Array.from(root.querySelectorAll("[data-jul-editor-block]")).find((e) => e.getAttribute("data-id") === bid);
  } else if (!v.detached) {
    el = Array.from(root.querySelectorAll("[data-mark-thread-id]")).find((e) => e.getAttribute("data-mark-thread-id") === v.thread.id);
  }
  if (!el) return null;
  return el.getBoundingClientRect().top - panel.getBoundingClientRect().top;
}
