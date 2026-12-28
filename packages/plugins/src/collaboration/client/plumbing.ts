import { applyOp } from "@jul-editor/core";
import type { Op } from "@jul-editor/core";
import { mapPoint, mapSelectionOver } from "../transform.js";
import type { CollabMessage, CollabStatus, WireOp } from "../types.js";
import { resolveWireOp } from "../wire.js";
import type { CollabCore } from "./state.js";
import type { OfflineOpsReason, Outbound, PendingOps } from "./types.js";

// Notification, status, peer-list and transport plumbing shared by every group.
export function createPlumbing(ctx: CollabCore) {
  const { env, state } = ctx;
  const { editor, registry, transport, clientId, onOfflineOps } = env;

  const notify = () => state.listeners.forEach((l) => l());

  function setStatus(next: CollabStatus): void {
    if (state.status === next) return;
    state.status = next;
    notify();
  }

  function rebuildPeers(): void {
    state.peersView = [...state.peers.values()]
      .sort((a, b) => (a.clientId < b.clientId ? -1 : 1))
      .map(({ synced: _synced, ...p }) => p);
    notify();
  }

  /** Hands undelivered ops to the host (never called with nothing to hand over). */
  function handOff(reason: OfflineOpsReason, inFlightOps: WireOp[], unsentOps: WireOp[], certain = inFlightOps.length === 0): void {
    const ops = [...inFlightOps, ...unsentOps];
    if (ops.length === 0 || !onOfflineOps) return;
    onOfflineOps(ops, { reason, inFlight: inFlightOps.length, unsent: unsentOps.length, certain });
  }

  function takePending(): PendingOps {
    const inFlightOps = state.inflight ? state.inflight.ops : [];
    const unsentOps = state.buffer;
    state.inflight = null;
    state.buffer = [];
    return { inFlightOps, unsentOps };
  }

  function send(message: Outbound): void {
    if (state.destroyed) return;
    state.stats.sent += 1;
    transport.send({ from: clientId, ...message } as CollabMessage);
  }

  const alive = (id: string): boolean => editor.getState().store.records.has(id);

  /** Applies wire ops to the editor as a remote (non-undoable) commit, mapping the local caret. */
  function applyToDisplay(ops: WireOp[]): void {
    if (ops.length === 0) return;
    let st = editor.getState().store;
    const core: Op[] = [];
    for (const w of ops) {
      const op = resolveWireOp(st, w);
      if (!op) continue;
      st = applyOp(st, op, registry).store;
      core.push(op);
    }
    if (core.length === 0) return;
    editor.applyRemote(core, { mapSelection: (sel) => mapSelectionOver(sel, ops, (id) => st.records.has(id)) });
    state.lastStore = editor.getState().store;
  }

  function mapPeerSelections(ops: WireOp[]): void {
    if (ops.length === 0 || state.peers.size === 0) return;
    let changed = false;
    for (const peer of state.peers.values()) {
      const sel = peer.selection;
      if (!sel) continue;
      const anchor = mapPoint(sel.anchor, ops, alive);
      const focus = mapPoint(sel.focus, ops, alive);
      const next = anchor && focus ? { anchor, focus } : null;
      if (JSON.stringify(next) !== JSON.stringify(sel)) {
        peer.selection = next;
        changed = true;
      }
    }
    if (changed) rebuildPeers();
  }

  return { notify, setStatus, rebuildPeers, handOff, takePending, send, applyToDisplay, mapPeerSelections };
}
