import type { EditorState } from "@jul-editor/core";
import type { WireOp } from "../types.js";
import { diffStores } from "../wire.js";
import type { CollabCore } from "./state.js";
import type { HandOff } from "./types.js";

export interface LocalCtx extends CollabCore {
  markActive(): void;
  schedulePresence(): void;
  submitLocal(ops: WireOp[]): void;
  handOff: HandOff;
}

// Local editor commits: diff against the last display store and hand the ops to sequencing.
export function createLocal(ctx: LocalCtx) {
  const { state, markActive, schedulePresence, submitLocal, handOff } = ctx;

  function onEditorChange(editorState: EditorState, meta?: { remote: boolean }): void {
    if (state.destroyed) return;
    if (meta?.remote) {
      state.lastStore = editorState.store;
      return;
    }
    markActive();
    if (editorState.store !== state.lastStore) {
      const ops = diffStores(state.lastStore, editorState.store);
      state.lastStore = editorState.store;
      if (ops.length > 0 && state.status === "connected") submitLocal(ops);
      else if (state.inflight) state.buffer.push(...ops); // made on top of a batch whose fate is unknown: handed over together, in order
      else handOff("offline", [], ops);
    }
    schedulePresence();
  }

  return { onEditorChange };
}
