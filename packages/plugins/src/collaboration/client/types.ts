import type { Store } from "@jul-editor/core";
import type { CollabMessage, CollabPeer, CollabStatus, CollabTransport, CollabUser, WireOp } from "../types.js";

export interface CollaborationOptions {
  transport: CollabTransport;
  user: CollabUser;
  docId: string;
  /** Unique per tab/connection (default: a fresh id). The leader election picks the lowest id. */
  clientId?: string;
  /** How long a joining client waits for existing peers to answer `hello` (default 400ms). */
  joinTimeoutMs?: number;
  /** Presence heartbeat period (default 4000ms). */
  heartbeatMs?: number;
  /** A peer silent for this long is dropped (default 3.5 x heartbeat). */
  peerTimeoutMs?: number;
  /** No local activity for this long marks the user idle (default 30000ms). */
  idleMs?: number;
  /** Min gap between caret/selection broadcasts (default 50ms, 0 = immediate). */
  presenceThrottleMs?: number;
  now?: () => number;
  /** Receives local ops the client could not deliver, instead of dropping them.
   * Called only when there is something to hand over. See README "Offline edits". */
  onOfflineOps?: (ops: WireOp[], info: OfflineOpsInfo) => void;
}

/** Why local ops were handed to `onOfflineOps`. */
export type OfflineOpsReason = "disconnect" | "offline" | "rejoin" | "resync" | "destroy";

export interface OfflineOpsInfo {
  reason: OfflineOpsReason;
  /** The first `inFlight` ops were sent but never acknowledged. */
  inFlight: number;
  /** The remaining ops were never sent (queued, or edited while the connection was down). */
  unsent: number;
  /** True: the authority confirmed that none of these ops is in the document, so
   * reapplying them cannot duplicate anything. False: nobody could tell about
   * the `inFlight` ones (destroyed before the answer, or the authority restarted
   * without `AuthorityOptions.sequenced`), so check the document first. */
  certain: boolean;
}

export interface CollabClientStats {
  /** display store differed from the authority's at quiescence and was repaired */
  repairs: number;
  /** full snapshot resyncs after a gap/rejected batch */
  resyncs: number;
  sent: number;
  received: number;
}

export interface CollabClient {
  readonly clientId: string;
  getUser(): CollabUser;
  setUser(user: CollabUser): void;
  getStatus(): CollabStatus;
  getPeers(): CollabPeer[];
  /** Fires on every status or peer list change. */
  subscribe(listener: () => void): () => void;
  isLeader(): boolean;
  /** Last sequence number applied to the shadow store. */
  getVersion(): number;
  /** The authority-replayed document state (what the display converges to). */
  getConfirmedStore(): Store;
  /** True when no local edit is waiting for the authority. */
  isSettled(): boolean;
  stats: CollabClientStats;
  /** Sends presence now, bypassing the throttle. */
  flushPresence(): void;
  destroy(): void;
}

/** Local ops no snapshot or ack has settled yet. */
export interface PendingOps {
  inFlightOps: WireOp[];
  unsentOps: WireOp[];
}

export type HandOff = (reason: OfflineOpsReason, inFlightOps: WireOp[], unsentOps: WireOp[], certain?: boolean) => void;

export interface PeerRec extends CollabPeer {
  synced: boolean;
}

export type Outbound = CollabMessage extends infer M ? (M extends CollabMessage ? Omit<M, "from"> : never) : never;
export type AppliedMsg = Extract<CollabMessage, { t: "applied" }>;
