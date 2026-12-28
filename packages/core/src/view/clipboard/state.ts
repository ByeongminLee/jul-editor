// Mutable state of one attachClipboard() call. The upload and paste/drop groups read and write it
// through this object (state.x) instead of closure variables, so the groups can live in their own modules.
export interface ClipboardState {
  /** Set by destroy(): a pending upload or rehost completion must not touch the editor any more. */
  destroyed: boolean;
  /** Cmd/Ctrl+Shift+V was pressed: the paste that follows is plain text. */
  shiftPaste: boolean;
  /** Uploads still running, by block id. */
  inflight: Map<string, Promise<boolean>>;
  /** The block type each staged upload was queued for, by block id. */
  uploadTypes: Map<string, string>;
}

export function createClipboardState(): ClipboardState {
  return { destroyed: false, shiftPaste: false, inflight: new Map(), uploadTypes: new Map() };
}
