import { useContext } from "react";
import type { CSSProperties, ReactNode } from "react";
import { CommentsContext, useComments } from "./context.js";
import { EN_COMMENT_LABELS } from "./labels.js";

// ---- add comment button / command ---------------------------------------------------------

export interface AddCommentButtonProps {
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  /** Called after the draft box was opened (e.g. to focus the panel). */
  onOpen?: () => void;
}

/** Starts a comment draft from the current selection. Drop it in `<Editor.BubbleMenu>` or a toolbar.
 * Disabled while no range is selected. Uses onMouseDown + preventDefault so the click does not
 * collapse the editor selection before the draft captures it. */
export function AddCommentButton({ className, style, children, onOpen }: AddCommentButtonProps): ReactNode {
  const ctx = useContext(CommentsContext);
  const c = useComments();
  const label = ctx?.labels.addComment ?? EN_COMMENT_LABELS.addComment;
  return (
    <button
      type="button"
      className={className}
      style={style}
      disabled={!c?.state.canAdd}
      aria-label={label}
      title={label}
      data-jul-editor-comment-add=""
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (c?.controller.beginDraft()) onOpen?.();
      }}
    >
      {children ?? label}
    </button>
  );
}
