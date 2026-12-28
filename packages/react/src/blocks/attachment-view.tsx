import { sanitizeUrl } from "@jul-editor/core";
import { useCallback, useSyncExternalStore } from "react";
import type { BundledViewProps } from "../context.js";

export { attachmentBlock, createAttachmentBlock } from "@jul-editor/core";

export function AttachmentView({block, editor, selected, readOnly, updateProps, locale = "en"}: BundledViewProps) {
  const subscribe = useCallback((listener: () => void) => editor?.onUpload(id => {if (id === block.id) listener();}) ?? (() => {}), [editor, block.id]);
  const snapshot = useCallback(() => editor?.getUploadState(block.id), [editor, block.id]);
  const upload = useSyncExternalStore(subscribe, snapshot, snapshot);
  const src = sanitizeUrl(String(block.props.src ?? ""), "image");
  const ko = locale === "ko";
  const name = String(block.props.name || (ko ? "첨부파일" : "Attachment"));
  return <figure data-jul-editor-attachment data-state={upload?.status ?? "ready"}>
    {src ? <a href={src} target="_blank" rel="noopener noreferrer" download>{name}</a> : <span>{name}</span>}
    <small>{String(block.props.mimeType ?? "")} · {Number(block.props.size ?? 0).toLocaleString()} B</small>
    {upload && <span role="status">{upload.status === "queued" ? (ko ? "업로드 대기" : "Pending upload") : upload.status === "uploading" ? (ko ? "업로드 중…" : "Uploading…") : (ko ? "업로드 실패" : "Upload failed")}</span>}
    {!readOnly && upload?.status === "error" && <button type="button" onClick={() => editor?.retryUpload(block.id)}>{ko ? "다시 시도" : "Retry"}</button>}
    {selected && !readOnly && <label>{ko ? "파일 URL" : "File URL"}<input key={String(block.props.src ?? "")} defaultValue={String(block.props.src ?? "")} onBlur={e => updateProps({src: sanitizeUrl(e.target.value, "image") ?? ""})}/></label>}
  </figure>;
}
