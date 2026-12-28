import { fromDoc, normalizeDoc } from "@jul-editor/core";
import type { CollabMessage, CollabStatus, WireOp } from "../types.js";
import { applyWireOps, diffStores, sameStore } from "../wire.js";
import { transformLists } from "../transform.js";
import type { CollabCore } from "./state.js";
import type { AppliedMsg, HandOff, Outbound, PendingOps } from "./types.js";

export interface SequencingCtx extends CollabCore {
  send(message: Outbound): void;
  setStatus(next: CollabStatus): void;
  handOff: HandOff;
  takePending(): PendingOps;
  applyToDisplay(ops: WireOp[]): void;
  mapPeerSelections(ops: WireOp[]): void;
  sendPresence(force?: boolean): void;
}

// Outbound edits: the leader sequences, followers keep one batch in flight and buffer the rest.
export function createSequencing(ctx: SequencingCtx) {
  const { env, state, send, setStatus, handOff, takePending, applyToDisplay, mapPeerSelections, sendPresence } = ctx;
  const { editor, registry, transport, clientId, serverMode } = env;

  function submitLocal(ops: WireOp[]): void {
    if (state.authority) {
      const applied = state.authority.submit(clientId, state.authority.getVersion(), state.nextBatch++, ops);
      if (!applied) {
        // refused (too large, say): peers never get it, so it leaves this screen too, after the editor's own commit is done
        handOff("resync", [], ops);
        state.dirty = true;
        queueMicrotask(() => { if (!state.destroyed) verify(); });
        return;
      }
      state.version = applied.seq;
      state.confirmed = state.authority.getStore();
      state.stats.sent += 1;
      transport.send(applied);
      mapPeerSelections(applied.ops); // my edit moves everyone else's carets too
      return;
    }
    state.buffer.push(...ops);
    pump();
  }

  function sendInflight(): void {
    if (!state.inflight) return;
    send({ t: "ops", base: state.version, batch: state.inflight.batch, ops: state.inflight.ops, ...(serverMode || !state.leaderId ? {} : { to: state.leaderId }) });
  }

  function pump(): void {
    if (state.inflight || state.buffer.length === 0 || state.status !== "connected" || (!serverMode && !state.leaderId)) return;
    state.inflight = { batch: state.nextBatch++, ops: state.buffer };
    state.buffer = [];
    sendInflight();
  }

  /** At quiescence the display must equal the replayed authority state; repair if a prediction was off. */
  function verify(): void {
    if (!state.dirty || state.inflight || state.buffer.length > 0) return;
    state.dirty = false;
    const display = editor.getState().store;
    if (sameStore(display, state.confirmed)) return;
    const ops = diffStores(display, state.confirmed);
    if (ops.length === 0) return;
    state.stats.repairs += 1;
    applyToDisplay(ops);
  }

  function handleApplied(msg: AppliedMsg): void {
    if (msg.seq <= state.version) return; // duplicate
    if (msg.seq !== state.version + 1) return requestResync(); // gap: we missed a batch
    editor.applyRemote([]); // flush a pending IME composition (its commit is diffed first)
    state.stats.received += 1;
    if (state.authority) {
      // leader: the authority already applied it (inside handleOps); only the display is behind
      state.version = state.authority.getVersion();
      state.confirmed = state.authority.getStore();
      applyToDisplay(msg.ops);
    } else {
      state.confirmed = applyWireOps(state.confirmed, msg.ops, registry).store;
      state.version = msg.seq;
      if (msg.origin === clientId && state.inflight && state.inflight.batch === msg.batch) {
        state.inflight = null; // ack; the server's rebased form is what `confirmed` just replayed
      } else {
        let remote = msg.ops;
        if (state.inflight) [state.inflight.ops, remote] = transformLists(state.inflight.ops, remote, false);
        if (state.buffer.length) [state.buffer, remote] = transformLists(state.buffer, remote, false);
        applyToDisplay(remote);
      }
    }
    state.dirty = true;
    mapPeerSelections(msg.ops);
    pump();
    verify();
  }

  /** Asks for a snapshot, naming my last batch so the answer says whether it was sequenced. */
  function requestSnapshot(): void {
    send({ t: "sync-request", batch: state.nextBatch - 1, ...(serverMode || !state.leaderId ? {} : { to: state.leaderId }) });
  }

  function requestResync(): void {
    state.stats.resyncs += 1;
    setStatus("syncing"); // pending edits stay put until the snapshot says what happened to the batch in flight
    requestSnapshot();
  }

  function handleSnapshot(msg: Extract<CollabMessage, { t: "snapshot" }>): void {
    // the answer to an older request, made before the batch now in flight was sent
    if (state.status === "connected" && state.inflight && msg.settled !== undefined && msg.settled < state.inflight.batch) return;
    const next = fromDoc(normalizeDoc(msg.doc, registry), registry);
    state.confirmed = next;
    state.version = msg.version;
    // the batch in flight is in the snapshot already when only its ack was lost
    if (state.inflight && msg.sequenced !== undefined && msg.sequenced >= state.inflight.batch) state.inflight = null;
    state.nextBatch = Math.max(state.nextBatch, (msg.settled ?? 0) + 1); // a reused clientId continues its numbering
    const { inFlightOps, unsentOps } = takePending();
    handOff(state.holdReason, inFlightOps, unsentOps, inFlightOps.length === 0 || msg.sequenced !== undefined);
    state.holdReason = "resync";
    applyToDisplay(diffStores(editor.getState().store, next));
    state.lastStore = editor.getState().store;
    state.dirty = true;
    verify();
    if (state.joinTimer) clearTimeout(state.joinTimer);
    if (state.leaderTimer) clearTimeout(state.leaderTimer);
    setStatus("connected");
    sendPresence(true);
    pump();
  }

  return { submitLocal, sendInflight, handleApplied, requestSnapshot, requestResync, handleSnapshot };
}
