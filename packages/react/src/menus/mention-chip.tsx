// <MentionChip> and useMentionText: the host-resolved text of one stored
// mention. Both read the same core registry the editor's live chips use, so
// a title is never shown while the reader has no access or the lookup is
// pending. The stored label is shown only for a kind without `renderChip`.
import type { ReactNode } from "react";
import { useCallback, useContext, useRef, useSyncExternalStore } from "react";
import { getMentionDisplayTexts, mentionDisplayStatus, mentionShownText, onMentionDisplayChange, registerMentionResolver } from "@jul-editor/core";
import { LabelsContext } from "../context.js";
import { EN_LABELS } from "../labels.js";
import type { MentionKindSpec } from "./types.js";

type RenderChip = NonNullable<MentionKindSpec["renderChip"]>;
type ChipResolver = { render: RenderChip; resolve: RenderChip };
const resolvers = new Map<string, ChipResolver>();

/** Keep resolver identity stable across renders. Call invalidateMentions() when the user changes. */
export function registerMentionKinds(kinds: Pick<MentionKindSpec, "id" | "renderChip">[] | undefined): void {
  for (const { id, renderChip } of kinds ?? []) {
    if (!renderChip) {
      resolvers.delete(id);
      registerMentionResolver(id, undefined);
      continue;
    }
    const entry: ChipResolver = resolvers.get(id) ?? { render: renderChip, resolve: target => entry.render(target) };
    entry.render = renderChip;
    resolvers.set(id, entry);
    registerMentionResolver(id, entry.resolve);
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
  const labels = useContext(LabelsContext);
  const status = shown.slice(0, split);
  let text = shown.slice(split + 1);
  // the untouched built-in text follows the locale; one the host set with setMentionDisplayTexts stays
  if (status === "deleted" && text === EN_LABELS.mentionDeleted) text = labels.mentionDeleted;
  if (status === "noAccess" && text === EN_LABELS.mentionNoAccess) text = labels.mentionNoAccess;
  return { status, text };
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
