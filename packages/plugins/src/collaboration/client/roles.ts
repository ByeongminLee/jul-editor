import { createAuthority } from "../authority.js";
import type { CollabStatus, WireOp } from "../types.js";
import type { CollabCore } from "./state.js";
import type { Outbound, PendingOps } from "./types.js";

export interface RolesCtx extends CollabCore {
  setStatus(next: CollabStatus): void;
  send(message: Outbound): void;
  takePending(): PendingOps;
  requestSnapshot(): void;
  submitLocal(ops: WireOp[]): void;
  sendPresence(force?: boolean): void;
}

// Leader election and the join handshake.
export function createRoles(ctx: RolesCtx) {
  const { env, state, setStatus, send, takePending, requestSnapshot, submitLocal, sendPresence } = ctx;
  const { editor, registry, clientId, serverMode, joinTimeoutMs } = env;

  function becomeLeader(initial: boolean): void {
    if (state.leaderTimer) clearTimeout(state.leaderTimer);
    if (initial) {
      state.confirmed = editor.getState().store; // the room's document is whatever the first member opened
      state.lastStore = state.confirmed;
      state.version = 0;
      takePending(); // edits still held from before a drop are part of that document
    }
    state.authority = createAuthority({ registry, store: state.confirmed, version: state.version, id: clientId });
    state.leaderId = clientId;
    send({ t: "leader", version: state.version });
    setStatus("connected");
    const pending = state.inflight ? [...state.inflight.ops, ...state.buffer] : state.buffer;
    state.inflight = null;
    state.buffer = [];
    if (pending.length) submitLocal(pending);
    sendPresence(true);
  }

  function electLeader(): void {
    // lowest clientId among the members that are synced (so a half-joined tab never wins)
    const candidates = [clientId, ...[...state.peers.values()].filter((p) => p.synced).map((p) => p.clientId)].sort();
    const winner = candidates[0]!;
    if (winner === clientId) return becomeLeader(false);
    state.leaderId = winner;
    if (state.leaderTimer) clearTimeout(state.leaderTimer);
    state.leaderTimer = setTimeout(() => {
      if (state.leaderId === winner && !state.destroyed && !state.authority) becomeLeader(false);
    }, joinTimeoutMs);
  }

  function decideRole(): void {
    state.joinTimer = null;
    if (state.destroyed || state.status !== "connecting" || serverMode) return;
    if (state.welcomeLeader) {
      state.leaderId = state.welcomeLeader;
      setStatus("syncing");
      requestSnapshot();
      return;
    }
    // nobody has a leader yet: every known peer is a fellow joiner, lowest id leads
    const winner = [clientId, ...state.peers.keys()].sort()[0]!;
    if (winner === clientId) return becomeLeader(true);
    state.leaderId = winner;
    state.leaderTimer = setTimeout(() => {
      if (!state.destroyed && !state.authority && state.status === "connecting") becomeLeader(true);
    }, joinTimeoutMs);
  }

  function join(): void {
    state.welcomeLeader = null;
    state.authority = null;
    state.leaderId = null;
    state.holdReason = "rejoin";
    setStatus("connecting");
    send({ t: "hello", user: state.user });
    if (serverMode) {
      setStatus("syncing");
      requestSnapshot();
    } else {
      state.joinTimer = setTimeout(decideRole, joinTimeoutMs);
    }
  }

  return { electLeader, decideRole, join };
}
