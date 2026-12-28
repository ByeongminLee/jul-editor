import { newId } from "@jul-editor/core";
import type { Editor } from "@jul-editor/core";
import { createCollabState } from "./state.js";
import type { CollabCore, CollabEnv } from "./state.js";
import { createPlumbing } from "./plumbing.js";
import { createPresence } from "./presence.js";
import { createSequencing } from "./sequencing.js";
import { createRoles } from "./roles.js";
import { createInbound } from "./inbound.js";
import { createLocal } from "./local.js";
import { createLiveness } from "./liveness.js";
import type { CollaborationOptions, CollabClient } from "./types.js";

export function createCollaboration(editor: Editor, options: CollaborationOptions): CollabClient {
  const { transport, docId } = options;
  const clientId = options.clientId ?? newId();
  const serverMode = transport.authority === "server";
  const joinTimeoutMs = options.joinTimeoutMs ?? 400;
  const heartbeatMs = options.heartbeatMs ?? 4000;
  const peerTimeoutMs = options.peerTimeoutMs ?? Math.round(heartbeatMs * 3.5);
  const idleMs = options.idleMs ?? 30000;
  const throttleMs = options.presenceThrottleMs ?? 50;
  const now = options.now ?? (() => Date.now());

  const env: CollabEnv = { editor, transport, registry: editor.getRegistry(), clientId, docId, serverMode, joinTimeoutMs, heartbeatMs, peerTimeoutMs, idleMs, throttleMs, now, onOfflineOps: options.onOfflineOps };
  const state = createCollabState(options.user, now, editor.getState().store);
  const core: CollabCore = { env, state };

  const { notify, setStatus, send, rebuildPeers, handOff, takePending, applyToDisplay, mapPeerSelections } = createPlumbing(core);
  const { sendPresence, schedulePresence, markActive } = createPresence({ ...core, send });
  const { submitLocal, sendInflight, handleApplied, requestSnapshot, requestResync, handleSnapshot } = createSequencing({ ...core, send, setStatus, handOff, takePending, applyToDisplay, mapPeerSelections, sendPresence });
  const { electLeader, decideRole, join } = createRoles({ ...core, setStatus, send, takePending, requestSnapshot, submitLocal, sendPresence });
  const { onMessage } = createInbound({ ...core, send, rebuildPeers, setStatus, decideRole, electLeader, requestSnapshot, requestResync, sendInflight, handleSnapshot, handleApplied });
  const { onEditorChange } = createLocal({ ...core, markActive, schedulePresence, submitLocal, handOff });
  const { tick } = createLiveness({ ...core, sendPresence, rebuildPeers, electLeader });

  const offChange = editor.on("change", onEditorChange);
  const offMessages = transport.onMessage(onMessage);
  const offStatus = transport.onStatus?.((s) => {
    if (state.destroyed) return;
    if (s === "disconnected") {
      setStatus("disconnected");
      state.authority = null;
      // a batch in flight may have been sequenced with only its ack lost: the
      // rejoin snapshot tells, so it is held (with the edits after it) until then
      if (!state.inflight) handOff("disconnect", [], takePending().unsentOps);
    } else if (state.status === "disconnected") {
      join(); // a fresh join: offline edits are replaced by the room's state (README: limits)
    }
  });

  state.tickTimer = setInterval(tick, Math.max(10, Math.min(heartbeatMs, Math.floor(idleMs / 2))));

  Promise.resolve(transport.connect(docId, clientId)).then(
    () => {
      if (!state.destroyed) join();
    },
    () => setStatus("disconnected"),
  );

  return {
    clientId,
    getUser: () => state.user,
    setUser(next) {
      state.user = next;
      sendPresence(true);
    },
    getStatus: () => state.status,
    getPeers: () => state.peersView,
    subscribe(listener) {
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    },
    isLeader: () => state.authority !== null,
    getVersion: () => state.version,
    getConfirmedStore: () => state.confirmed,
    isSettled: () => !state.inflight && state.buffer.length === 0,
    stats: state.stats,
    flushPresence: () => sendPresence(true),
    destroy() {
      if (state.destroyed) return;
      if (state.status === "connected" || state.status === "syncing") send({ t: "leave" });
      state.destroyed = true;
      const { inFlightOps, unsentOps } = takePending();
      handOff("destroy", inFlightOps, unsentOps);
      offChange();
      offMessages();
      offStatus?.();
      for (const t of [state.joinTimer, state.leaderTimer, state.presenceTimer]) if (t) clearTimeout(t);
      if (state.tickTimer) clearInterval(state.tickTimer);
      state.peers.clear();
      state.peersView = [];
      state.status = "disconnected";
      transport.disconnect();
      notify();
    },
  };
}
