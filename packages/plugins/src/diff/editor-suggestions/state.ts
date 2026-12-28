import type { Doc } from "@jul-editor/core";
import type { InlineDiff } from "../inline-diff.js";
import { EMPTY_DIFF } from "./types.js";

// Mutable state of one createEditorSuggestions() call. The control, compute and create groups
// read and write it through this object (state.x) instead of closure variables.
export interface SuggestionState {
  /** the suggestion ("base") or the original ("proposed") */
  other: Doc | null;
  diff: InlineDiff;
  listeners: Set<() => void>;
  destroyed: boolean;
  ctlEl: HTMLElement | null;
  activeId: string | null;
  hideTimer: ReturnType<typeof setTimeout> | undefined;
  /** blockId -> change id for changes that have no inline element to hover (props, moves, void blocks) */
  blockChange: Map<string, string>;
}

export function createSuggestionState(initialProposed: Doc | null): SuggestionState {
  return { other: initialProposed, diff: EMPTY_DIFF, listeners: new Set(), destroyed: false, ctlEl: null, activeId: null, hideTimer: undefined, blockChange: new Map() };
}
