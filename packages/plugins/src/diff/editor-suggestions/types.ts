import type { Doc, Registry } from "@jul-editor/core";
import { computeInlineDiff } from "../inline-diff.js";
import type { ChangeAttribution, InlineChange, InlineDiff } from "../inline-diff.js";
import type { EditorSuggestionLabels } from "./labels-css.js";

export interface EditorSuggestionsOptions {
  registry?: Registry;
  perspective?: "base" | "proposed";
  attribute?: (change: InlineChange) => ChangeAttribution | undefined;
  labels?: Partial<EditorSuggestionLabels>;
  /** Decoration key; change it to run two controllers on one editor. Default "jul-suggestions". */
  decorationKey?: string;
  /** false: decorate only, no floating Accept/Reject control (the host draws its own list from `changes`). */
  controls?: boolean;
  /** Text hunk granularity, see ComputeInlineDiffOptions. Default "word". */
  granularity?: "char" | "word";
}

export interface EditorSuggestions {
  /** Pending changes of the current diff. */
  readonly changes: readonly InlineChange[];
  readonly diff: InlineDiff;
  /** The suggestion that is still undecided, as a whole Doc: what the editor would become after
   * "accept all". Perspective "base": the proposal minus rejected changes. "proposed": the editor
   * doc itself. null while suggestion mode is off. Compare the editor/original doc against this in
   * a Review or Diff view so partial decisions are respected. */
  readonly remainingProposal: Doc | null;
  accept(changeId: string): void;
  reject(changeId: string): void;
  acceptAll(): void;
  rejectAll(): void;
  /** Replaces the suggestion (or the original, for perspective "proposed"). */
  setProposed(doc: Doc | null): void;
  /** Called after every recompute; the returned function unsubscribes. */
  subscribe(listener: () => void): () => void;
  destroy(): void;
}

export const EMPTY_DIFF: InlineDiff = computeInlineDiff({ version: 1, blocks: [] }, { version: 1, blocks: [] });

export interface Anchor {
  blockId: string;
  offset: number;
}

export interface FlatInfo {
  parentId: string | null;
  index: number;
  siblings: string[];
  contentLen: number;
  hasContent: boolean;
}
