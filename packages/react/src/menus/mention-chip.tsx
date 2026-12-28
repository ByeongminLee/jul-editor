// <MentionChip> and useMentionText: the host-resolved text of one stored
// mention. Both read the same core registry the editor's live chips use, so
// a title is never shown while the reader has no access or the lookup is
// pending. The stored label is shown only for a kind without `renderChip`.
import type { ReactNode } from "react";
import { useEffect, useReducer, useRef } from "react";
import { mentionDisplayStatus, mentionShownText, onMentionDisplayChange, registerMentionResolver } from "@jul-editor/core";
import type { MentionKindSpec } from "./types.js";

/** Registers each kind's `renderChip` with the core display registry (a kind without one shows its stored label). */
export function registerMentionKinds(kinds: MentionKindSpec[] | undefined): void {
  for (const k of kinds ?? []) {
    const render = k.renderChip;
    registerMentionResolver(k.id, render ? (target) => render({ kind: target.kind, id: target.id, label: target.label }) : undefined);
  }
}

/** Re-renders when the host-resolved state of this mention (or any mention of its kind) changes. */
export function useMentionText(kind: string, id: string, label: string): { text: string; status: string } {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(
    () =>
      onMentionDisplayChange((k, i) => {
        if ((k === undefined || k === kind) && (i === undefined || i === id)) bump();
      }),
    [kind, id],
  );
  return { text: mentionShownText(kind, id, label), status: mentionDisplayStatus(kind, id) };
}

export interface MentionChipProps {
  /** Optional: when given, its `renderChip`s are registered before the chip resolves. */
  kinds?: MentionKindSpec[];
  kind: string;
  id: string;
  /** The label stored when the mention was inserted (a fallback only for kinds without `renderChip`). */
  label: string;
}

export function MentionChip({ kinds, kind, id, label }: MentionChipProps): ReactNode {
  const registered = useRef<MentionKindSpec[] | null>(null);
  if (kinds && registered.current !== kinds) {
    registered.current = kinds;
    registerMentionKinds(kinds); // before the first read, so no stored label shows
  }
  const { text, status } = useMentionText(kind, id, label);
  return (
    <span data-jul-editor-mention-chip="" data-mention-kind={kind} data-mention-id={id} data-state={status} aria-label={text}>
      {text}
    </span>
  );
}
