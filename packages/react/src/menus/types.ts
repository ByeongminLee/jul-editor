import type { ReactNode } from "react";
// Shared item shapes for the menus.
export interface MentionItem {
  id: string;
  label: string;
  /** "user" | "post" | "tag" for the legacy menu; any host kind id otherwise. */
  kind: string;
}

/** A result a host kind's `search` returns. */
export interface MentionSearchResult {
  id: string;
  label: string;
}

/** What `renderChip` tells the chip. `ok` carries the host's current label;
 * `noAccess` and `deleted` hide the stored label, so a private title never
 * has to be stored in the document. */
export type MentionChipState = { status: "ok"; label: string } | { status: "noAccess" } | { status: "deleted" };

/** A host-defined mention kind (`<Editor.MentionMenu kinds={...}>`). */
export interface MentionKindSpec {
  id: string;
  label: string;
  /** Called once per query, after the 100ms debounce. `signal` aborts when a newer query starts. */
  search(query: string, signal: AbortSignal): Promise<MentionSearchResult[]> | MentionSearchResult[];
  /** Custom option markup; the default is the label. */
  renderItem?: (item: MentionItem, state: { active: boolean }) => ReactNode;
  /** Resolves the chip's current state; the default shows the stored label. Call `invalidateMentions()` when the user changes. */
  renderChip?: (mention: { kind: string; id: string; label: string }) => MentionChipState | Promise<MentionChipState>;
}

/** Classes for the default suggestion-menu markup; render props own their markup. */
export interface SuggestionMenuClassNames {
  container?: string;
  item?: string;
  text?: string;
  description?: string;
  empty?: string;
  loading?: string;
}
