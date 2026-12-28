import type { CollabMessage, CollabStatus, CollabUser } from "../types.js";
import type { CollabCore } from "./state.js";
import type { AppliedMsg, Outbound, PeerRec } from "./types.js";

export interface InboundCtx extends CollabCore {
  send(message: Outbound): void;
  rebuildPeers(): void;
  setStatus(next: CollabStatus): void;
  decideRole(): void;
  electLeader(): void;
  requestSnapshot(): void;
  requestResync(): void;
  sendInflight(): void;
  handleSnapshot(msg: Extract<CollabMessage, { t: "snapshot" }>): void;
  handleApplied(msg: AppliedMsg): void;
}

// Everything a remote message can do to this client: peers, join/leader handshake, ops, presence.
export function createInbound(ctx: InboundCtx) {
  const { env, state, send, rebuildPeers, setStatus, decideRole, electLeader, requestSnapshot, requestResync, sendInflight, handleSnapshot, handleApplied } = ctx;
  const { transport, clientId, serverMode, now } = env;

  function touchPeer(from: string, patch: Partial<PeerRec> & { user?: CollabUser }): PeerRec {
    let p = state.peers.get(from);
    if (!p) {
      p = { clientId: from, user: patch.user ?? { id: from, name: "Anonymous", color: "#888" }, selection: null, status: "active", lastSeen: now(), synced: false };
      state.peers.set(from, p);
    }
    Object.assign(p, patch, { lastSeen: now() });
    return p;
  }

  function onMessage(msg: CollabMessage): void {
    if (state.destroyed || msg.from === clientId) return;
    if (msg.to && msg.to !== clientId) return;
    switch (msg.t) {
      case "hello":
        touchPeer(msg.from, { user: msg.user });
        rebuildPeers();
        send({ t: "welcome", to: msg.from, user: state.user, leader: state.leaderId && state.status === "connected" ? state.leaderId : null });
        break;
      case "welcome":
        touchPeer(msg.from, { user: msg.user, synced: !!msg.leader });
        rebuildPeers();
        if (msg.leader && state.status === "connecting") {
          state.welcomeLeader = msg.leader;
          if (state.joinTimer) clearTimeout(state.joinTimer);
          decideRole();
        }
        break;
      case "leader":
        if (state.authority && msg.from > clientId) break; // we already lead and outrank the claimant
        state.authority = null;
        state.leaderId = msg.from;
        touchPeer(msg.from, { synced: true });
        if (state.leaderTimer) clearTimeout(state.leaderTimer);
        if (state.status !== "connected") {
          setStatus("syncing");
          requestSnapshot();
        } else if (msg.version > state.version) requestResync();
        else sendInflight(); // resend what the previous leader may never have sequenced
        break;
      case "snapshot":
        handleSnapshot(msg);
        break;
      case "sync-request":
      case "ops":
        if (!state.authority) break;
        for (const out of state.authority.handle(msg)) {
          if (out.t === "applied") {
            state.stats.sent += 1;
            transport.send(out);
            handleApplied(out);
          } else transport.send(out);
        }
        break;
      case "applied":
        if (state.status === "connected") handleApplied(msg);
        break;
      case "presence": {
        touchPeer(msg.from, { user: msg.user, selection: msg.selection, status: msg.status, synced: msg.synced });
        rebuildPeers();
        break;
      }
      case "leave":
        if (state.peers.delete(msg.from)) rebuildPeers();
        if (msg.from === state.leaderId && !serverMode && !state.authority) electLeader();
        break;
    }
  }

  return { onMessage };
}
