// <MentionChip> and useMentionText: the host-resolved text of one stored
// mention. Both read the same core registry the editor's live chips use, so
// a title is never shown while the reader has no access or the lookup is
// pending. The stored label is shown only for a kind without `renderChip`.
import type { ReactNode } from "react";
import { useCallback, useRef, useSyncExternalStore } from "react";
import { getMentionDisplayTexts, mentionDisplayStatus, mentionShownText, onMentionDisplayChange, registerMentionResolver } from "@jul-editor/core";
import type { MentionKindSpec } from "./types.js";

/** Registers each kind's `renderChip` with the core display registry (a kind without one shows its stored label). */
export function registerMentionKinds(kinds: Pick<MentionKindSpec, "id" | "renderChip">[] | undefined): void {
  for (const k of kinds ?? []) {
    const render = k.renderChip;
    registerMentionResolver(k.id, render ? (target) => render({ kind: target.kind, id: target.id, label: target.label }) : undefined);
  }
}

/** Re-renders when the host-resolved state of this mention (or any mention of its kind) changes. An external store, not
 * an effect: an answer can land between the first render and the subscription. `serverPending`: server output, and
 * the hydration render that must match it, show the pending text. */
export function useMentionText(kind: string, id: string, label: string, serverPending = false): { text: string; status: string } {
  const subscribe = useCallback(
    (onChange: () => void) =>
      onMentionDisplayChange((k, i) => {
        if ((k === undefined || k === kind) && (i === undefined || i === id)) onChange();
      }),
    [kind, id],
  );
  const read = () => `${mentionDisplayStatus(kind, id)}\n${mentionShownText(kind, id, label)}`;
  const shown = useSyncExternalStore(subscribe, read, serverPending ? () => `pending\n${getMentionDisplayTexts().pending}` : read);
  const split = shown.indexOf("\n");
  return { status: shown.slice(0, split), text: shown.slice(split + 1) };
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
