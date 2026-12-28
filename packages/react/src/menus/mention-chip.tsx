// <MentionChip>: shows one stored mention. With the kind's `renderChip`, it
// asks the host for the current label, "No access" or "Deleted". Without it,
// or while the answer is pending, it shows the label stored at insertion.
import type { ReactNode } from "react";
import { useContext, useEffect, useState } from "react";
import { LabelsContext } from "../context.js";
import type { MentionChipState, MentionKindSpec } from "./types.js";

export interface MentionChipProps {
  kinds: MentionKindSpec[];
  kind: string;
  id: string;
  /** The label stored when the mention was inserted. */
  label: string;
}

export function MentionChip({ kinds, kind, id, label }: MentionChipProps): ReactNode {
  const labels = useContext(LabelsContext);
  const [state, setState] = useState<MentionChipState | null>(null);
  const spec = kinds.find((k) => k.id === kind);
  const renderChip = spec?.renderChip;

  useEffect(() => {
    setState(null);
    if (!renderChip) return;
    let live = true;
    Promise.resolve()
      .then(() => renderChip({ kind, id, label }))
      .then(
        (next) => live && setState(next),
        () => live && setState(null), // a failed lookup falls back to the stored label
      );
    return () => {
      live = false;
    };
    // The stored label is only the fallback; a re-lookup is keyed on the target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderChip, kind, id]);

  const prefix = kind === "tag" ? "#" : "";
  let text = `${prefix}${label}`;
  let status = "ok";
  if (state?.status === "ok") text = `${prefix}${state.label}`;
  if (state?.status === "noAccess") {
    text = labels.mentionNoAccess;
    status = "noAccess";
  }
  if (state?.status === "deleted") {
    text = labels.mentionDeleted;
    status = "deleted";
  }
  return (
    <span data-jul-editor-mention-chip="" data-mention-kind={kind} data-mention-id={id} data-state={status}>
      {text}
    </span>
  );
}
