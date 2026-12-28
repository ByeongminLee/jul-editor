import type { CollabCore } from "./state.js";

export interface LivenessCtx extends CollabCore {
  sendPresence(force?: boolean): void;
  rebuildPeers(): void;
  electLeader(): void;
}

// The interval tick: idle marking, heartbeat, and dropping silent peers.
export function createLiveness(ctx: LivenessCtx) {
  const { env, state, sendPresence, rebuildPeers, electLeader } = ctx;
  const { idleMs, heartbeatMs, peerTimeoutMs, serverMode, now } = env;

  function tick(): void {
    const t = now();
    if (state.localStatus === "active" && t - state.lastActive > idleMs) {
      state.localStatus = "idle";
      sendPresence();
    }
    if (t - state.lastBeat >= heartbeatMs) {
      state.lastBeat = t;
      sendPresence(true);
    }
    let removedLeader = false;
    for (const [id, p] of state.peers) {
      if (t - p.lastSeen > peerTimeoutMs) {
        state.peers.delete(id);
        if (id === state.leaderId) removedLeader = true;
        rebuildPeers();
      }
    }
    if (removedLeader && !serverMode) electLeader();
  }

  return { tick };
}
