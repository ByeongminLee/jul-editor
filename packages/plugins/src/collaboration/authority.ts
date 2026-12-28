// The sequencer. It owns the authoritative store of one document and turns
// client batches into a single total order:
//
//   client --ops{base,batch}--> authority --applied{seq}--> everyone
//
// A batch sent against `base` may be concurrent with batches sequenced after
// `base`; the authority rewrites it over them (transform.ts) before applying.
// The same class runs inside a leader browser tab (transport authority
// "peer") or inside a backend process (authority "server": host it behind a
// WebSocket room and forward every received CollabMessage to `handle`, then
// broadcast whatever it returns). It is pure and synchronous: no timers, no I/O.

import { fromDoc, normalizeDoc, recordToBlock, toDoc } from "@jul-editor/core";
import type { Doc, Registry, Store } from "@jul-editor/core";
import { transformLists } from "./transform.js";
import type { CollabMessage, WireOp } from "./types.js";
import { applyWireOps, diffStores, sameStore } from "./wire.js";
import { validateWireOps } from "./validate.js";
import type { WireLimits } from "./validate.js";

export interface AuthorityOptions {
  registry: Registry;
  /** Initial document (untrusted JSON is normalized). Ignored when `store` is given. */
  doc?: Doc;
  /** Take over an existing store/version (leader hand-off). */
  store?: Store;
  version?: number;
  /** Authority id used as `from` (default "server"). */
  id?: string;
  /** How many sequenced batches are kept to rebase late client batches (default 1000). */
  logLimit?: number;
  /** The highest batch number sequenced per client id, restored by a host that
   * persists it (README "What the host persists"). Without it a restarted
   * authority answers "unknown" to a client whose last batch predates it. */
  sequenced?: Iterable<readonly [clientId: string, batch: number]>;
  /** Caps for untrusted batches (see validate.ts; defaults apply per field). */
  limits?: Partial<WireLimits>;
}

export interface Authority {
  readonly id: string;
  getVersion(): number;
  getStore(): Store;
  snapshot(): { version: number; doc: Doc };
  /** Sequences one client batch. `null` means the batch is too old (or from the
   * future) to rebase, or it fails validateWireOps: the sender must resync from a snapshot. */
  submit(from: string, base: number, batch: number, ops: WireOp[]): Extract<CollabMessage, { t: "applied" }> | null;
  /** Protocol entry point for a hosted authority: feed it received messages,
   * broadcast (or address, see `to`) everything it returns. Handles `ops`
   * and `sync-request`; other messages (presence, hello...) return [] and are
   * expected to be relayed by the host. Batches from one client must be
   * numbered upwards: sequenced repeats are ignored, refused ones get a snapshot
   * (`submit` does not check). `message.from` must be the sender's real client
   * id, so the host sets or verifies it. */
  handle(message: CollabMessage): CollabMessage[];
}

/** Per-client batch progress tracked by the authority. */
export interface ClientBatches {
  /** highest batch sequenced */
  last: number;
  /** nothing up to here will be sequenced any more */
  settled: number;
  /** batches up to here were sent before this authority knew the client: it cannot tell */
  unknown: number;
}

const batchNumber = (n: unknown): number => (typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : 0);

/** Closes batches through batch and reports the last known sequenced batch. */
export function settle(clients: Map<string, ClientBatches>, clientId: string, batch: number): { settled: number; sequenced?: number } {
  let c = clients.get(clientId);
  if (!c) clients.set(clientId, (c = { last: 0, settled: 0, unknown: batch }));
  c.settled = Math.max(c.settled, batch);
  return { settled: c.settled, ...(c.last >= batch || batch > c.unknown ? { sequenced: c.last } : {}) };
}

/** Applies a batch and pins generated block ids for deterministic replay. */
export function applyPinned(store: Store, ops: readonly WireOp[], registry: Registry): { store: Store; ops: WireOp[] } {
  const pinned = ops.map((op) => {
    const r = applyWireOps(store, [op], registry);
    store = r.store;
    if (r.changedIds.size === 0) return op;
    if (op.type === "insertBlock") return { ...op, block: recordToBlock(store, op.block.id) };
    if (op.type === "replaceBlock") return { ...op, block: recordToBlock(store, op.id) };
    return op;
  });
  return { store, ops: pinned };
}

export function createAuthority(options: AuthorityOptions): Authority {
  const { registry } = options;
  const id = options.id ?? "server";
  const limit = options.logLimit ?? 1000;
  let store: Store = options.store ?? fromDoc(normalizeDoc(options.doc ?? { version: 1, blocks: [{ id: "root", type: "paragraph", props: {}, content: [] }] }, registry), registry);
  let version = options.version ?? 0;
  const log: { seq: number; ops: WireOp[] }[] = [];
  const limits = options.limits;
  // ponytail: one small entry per client id for the life of the room; evict old ones if a room lives for months
  const clients = new Map<string, ClientBatches>();
  for (const [client, batch] of options.sequenced ?? []) clients.set(client, { last: batch, settled: batch, unknown: 0 });

  /** The snapshot for one client. Concurrent edits can leave a document that
   * normalizeDoc repairs with fresh random ids (every block removed, a table
   * with a missing cell). The receiver normalizes too, so without this it would
   * hold blocks nobody else has: the repair is sequenced for everyone first. */
  function answer(to: string, batch: number): CollabMessage[] {
    const fixed = fromDoc(normalizeDoc(toDoc(store), registry), registry);
    const repair = sameStore(store, fixed) ? null : submit(id, version, 0, diffStores(store, fixed));
    const { version: v, doc } = snapshot();
    return [...(repair ? [repair] : []), { t: "snapshot", from: id, to, version: v, doc, ...settle(clients, to, batch) }];
  }

  function snapshot() {
    return { version, doc: toDoc(store) };
  }

  function submit(from: string, base: number, batch: number, ops: WireOp[]) {
    if (!Number.isSafeInteger(base) || base < 0 || base > version) return null;
    const checked = validateWireOps(ops, { registry, limits });
    if (!checked.ok) return null; // untrusted input: unknown block/mark, unsafe URL, too big
    ops = checked.ops;
    const oldest = log.length ? log[0]!.seq : version + 1;
    if (base < oldest - 1) return null; // fell out of the rebase window
    let rebased = ops;
    for (const entry of log) {
      if (entry.seq <= base) continue;
      rebased = transformLists(rebased, entry.ops, false)[0]; // earlier-sequenced side wins ties
    }
    ({ store, ops: rebased } = applyPinned(store, rebased, registry));
    version += 1;
    if (Number.isSafeInteger(batch)) {
      const c = clients.get(from);
      if (!c) clients.set(from, { last: batch, settled: batch, unknown: 0 });
      else {
        c.last = Math.max(c.last, batch);
        c.settled = Math.max(c.settled, batch);
      }
    }
    log.push({ seq: version, ops: rebased });
    if (log.length > limit) log.shift();
    return { t: "applied" as const, from: id, seq: version, origin: from, batch, ops: rebased };
  }

  return {
    id,
    getVersion: () => version,
    getStore: () => store,
    snapshot,
    submit,
    handle(message) {
      if (message.t === "sync-request") {
        return answer(message.from, batchNumber(message.batch));
      }
      if (message.t === "ops") {
        const batch = batchNumber(message.batch);
        const client = clients.get(message.from);
        if (client && batch > 0 && batch <= client.settled) return batch <= client.last ? [] : answer(message.from, batch);
        const applied = submit(message.from, message.base, message.batch, message.ops);
        if (applied) return [applied];
        // resync the sender; this batch was refused just now, so the answer about it is certain
        if (!clients.has(message.from)) clients.set(message.from, { last: 0, settled: 0, unknown: 0 });
        return answer(message.from, batch);
      }
      return [];
    },
  };
}
