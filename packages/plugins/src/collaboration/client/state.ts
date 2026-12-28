import type { Editor, Store } from "@jul-editor/core";
import type { Authority } from "../authority.js";
import type { CollabPeer, CollabPresenceStatus, CollabStatus, CollabTransport, CollabUser, WireOp } from "../types.js";
import type { CollabClientStats, CollaborationOptions, PeerRec } from "./types.js";

// Immutable wiring of one createCollaboration() call (set once, never reassigned).
export interface CollabEnv {
  editor: Editor;
  transport: CollabTransport;
  registry: ReturnType<Editor["getRegistry"]>;
  clientId: string;
  docId: string;
  serverMode: boolean;
  joinTimeoutMs: number;
  heartbeatMs: number;
  peerTimeoutMs: number;
  idleMs: number;
  throttleMs: number;
  now: () => number;
  onOfflineOps: CollaborationOptions["onOfflineOps"];
}

// Mutable state of one createCollaboration() call. Every group reads and writes it through
// this object (state.x) instead of closure variables, so the groups can live in their own modules.
export interface CollabState {
  user: CollabUser;
  status: CollabStatus;
  destroyed: boolean;
  leaderId: string | null;
  authority: Authority | null;
  /** shadow store = the authority's document as this client has replayed it */
  confirmed: Store;
  version: number;
  /** my unacknowledged edits: one batch in flight, the rest buffered (Jupiter style) */
  inflight: { batch: number; ops: WireOp[] } | null;
  buffer: WireOp[];
  nextBatch: number;
  /** why a snapshot would replace pending edits: a new connection, or a gap/refused batch */
  holdReason: "rejoin" | "resync";
  /** display store as of the last diff, so a local commit is diffed against it */
  lastStore: Store;
  dirty: boolean;
  stats: CollabClientStats;
  peers: Map<string, PeerRec>;
  peersView: CollabPeer[];
  listeners: Set<() => void>;
  joinTimer: ReturnType<typeof setTimeout> | null;
  leaderTimer: ReturnType<typeof setTimeout> | null;
  presenceTimer: ReturnType<typeof setTimeout> | null;
  tickTimer: ReturnType<typeof setInterval> | null;
  welcomeLeader: string | null;
  localStatus: CollabPresenceStatus;
  lastActive: number;
  lastBeat: number;
  lastPresenceJson: string;
}

export interface CollabCore {
  env: CollabEnv;
  state: CollabState;
}

export function createCollabState(user: CollabUser, now: () => number, store: Store): CollabState {
  return {
    user,
    status: "connecting",
    destroyed: false,
    leaderId: null,
    authority: null,
    confirmed: store,
    version: 0,
    inflight: null,
    buffer: [],
    nextBatch: 1,
    holdReason: "resync",
    lastStore: store,
    dirty: false,
    stats: { repairs: 0, resyncs: 0, sent: 0, received: 0 },
    peers: new Map(),
    peersView: [],
    listeners: new Set(),
    joinTimer: null,
    leaderTimer: null,
    presenceTimer: null,
    tickTimer: null,
    welcomeLeader: null,
    localStatus: "active",
    lastActive: now(),
    lastBeat: 0,
    lastPresenceJson: "",
  };
}
