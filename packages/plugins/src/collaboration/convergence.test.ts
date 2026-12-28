// @vitest-environment jsdom
// Seeded random sessions: three clients, one server-style authority, every
// kind of edit (typing, bold toggles that become setMark, splits, deletes,
// new blocks, moves, removes, undo). Each session must end with identical
// documents on every editor and in the authority.
//
// The second kind of session also drops connections: right after an edit was
// sequenced (its ack is lost), before the edit reached the server, or for the
// whole room with a server restart that rebuilds the document from the persisted
// batches. A small host reapplies what onOfflineOps hands over.
// The third only types and drops, so it can check that every typed character
// ends up in the document exactly once.
//
// Size: COLLAB_ROUNDS (default 40) sessions starting at COLLAB_FIRST_SEED
// (default 1). The 10,000-round check runs this file in parallel processes
// with different COLLAB_FIRST_SEED values (for example 1, 1001, ... 9001 with 1000 rounds each).
import { contentLength, coreRegistry, fromDoc, normalizeDoc, toDoc } from "@jul-editor/core";
import type { Doc, Op, Store, Transaction } from "@jul-editor/core";
import { afterEach, describe, expect, it } from "vitest";
import { createMemoryHub } from "./memory-transport.js";
import type { MemoryHub, MemoryTransport } from "./memory-transport.js";
import { connect, docJson, docOf, makeEditor, para, type, until } from "./test-utils.js";
import type { Peer } from "./test-utils.js";
import type { WireOp } from "./types.js";
import { applyWireOps, resolveWireOp } from "./wire.js";

const ROUNDS = Number(process.env.COLLAB_ROUNDS ?? 40);
const FIRST_SEED = Number(process.env.COLLAB_FIRST_SEED ?? 1);
const STEPS = 30;

const live: Peer[] = [];
afterEach(() => {
  for (const p of live.splice(0)) p.client.destroy();
  document.body.innerHTML = "";
});

async function session(seed: number): Promise<void> {
  const doc: Doc = docOf(para("a", "hello world"), para("b", "second line"));
  const hub = createMemoryHub({ authority: { registry: coreRegistry, doc } });
  const peers = ["a", "b", "c"].map((n) => connect(hub, makeEditor(doc), n));
  live.push(...peers);
  for (const p of peers) await until(() => p.client.getStatus() === "connected", hub);

  let s = seed;
  const rnd = (n: number): number => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return s % n;
  };
  const len = (store: Store, id: string) => contentLength(store.records.get(id)?.content);

  for (let step = 0; step < STEPS; step++) {
    const p = peers[rnd(peers.length)]!;
    const st = p.editor.getState().store;
    const ids = st.rootIds;
    if (ids.length === 0) continue;
    const id = ids[rnd(ids.length)]!;
    const n = len(st, id);
    const r = rnd(100);
    if (r < 30) type(p.editor, id, rnd(n + 1), String.fromCharCode(97 + rnd(26)));
    else if (r < 42 && n > 0) {
      const a = rnd(n);
      const b = a + 1 + rnd(n - a);
      p.editor.update((tx) => tx.toggleMark({ type: "text", anchor: { blockId: id, offset: a }, focus: { blockId: id, offset: b } }, "bold"));
    } else if (r < 52) p.editor.update((tx) => tx.splitBlock({ blockId: id, offset: rnd(n + 1) }));
    else if (r < 60 && n > 0) {
      const a = rnd(n);
      const b = Math.min(n, a + 1 + rnd(3));
      p.editor.update((tx) => tx.replaceContent(id, a, b, []));
    } else if (r < 66) p.editor.update((tx) => tx.insertBlock(null, rnd(ids.length + 1), para(`n${seed}-${step}`, "new")));
    else if (r < 74 && ids.length > 1) p.editor.update((tx) => tx.moveBlock(id, null, rnd(ids.length)));
    else if (r < 80 && ids.length > 2) p.editor.update((tx) => tx.removeBlock(id));
    else if (r < 90) p.editor.commands.undo();
    else p.editor.update((tx) => tx.splitBlock({ blockId: id, offset: n }));
    if (step % 3 === 0) await hub.idle();
  }
  for (let i = 0; i < 3; i++) await hub.idle();

  const authorityDoc = JSON.stringify(toDoc(hub.authority!.getStore()));
  for (const p of peers) {
    expect(p.client.isSettled(), `seed ${seed}: ${p.client.clientId} still has pending ops`).toBe(true);
    expect(docJson(p.editor), `seed ${seed}: ${p.client.clientId} diverged`).toBe(authorityDoc);
    expect(JSON.stringify(toDoc(p.client.getConfirmedStore() as Store))).toBe(authorityDoc);
  }
  for (const p of peers) p.client.destroy();
}

interface Member extends Peer {
  transport: MemoryTransport;
  /** ops handed over by the client, waiting for the next connection */
  handed: WireOp[];
}

function toTx(tx: Transaction, op: Op): Transaction {
  switch (op.type) {
    case "insertBlock": return tx.insertBlock(op.parentId, op.index, op.block);
    case "removeBlock": return tx.removeBlock(op.id);
    case "moveBlock": return tx.moveBlock(op.id, op.newParentId, op.index);
    case "setProps": return tx.setProps(op.id, op.patch);
    case "setType": return tx.setType(op.id, op.blockType, op.props);
    case "replaceContent": return tx.replaceContent(op.id, op.from, op.to, op.inlines);
    case "replaceBlock": return tx.replaceBlock(op.id, op.block);
    case "setMark": return tx.setMark(op.id, op.from, op.to, op.mark, op.add);
  }
}

/** What a host does with handed-over ops: apply them to the document it got back. */
function reapply(m: Member): void {
  if (m.client.getStatus() !== "connected") return;
  for (const wire of m.handed.splice(0)) {
    const op = resolveWireOp(m.editor.getState().store, wire);
    if (op) m.editor.update((tx) => toTx(tx, op));
  }
}

async function droppingSession(seed: number, typingOnly: boolean): Promise<void> {
  const doc: Doc = docOf(para("a", "hello world"), para("b", "second line"));
  const hub = createMemoryHub({ authority: { registry: coreRegistry, doc } });
  // the host's op table: one row per batch, written before the batch is broadcast
  const rows: { client: string; batch: number; ops: WireOp[] }[] = [];
  const persist = (h: MemoryHub) => {
    const authority = h.authority!;
    const handle = authority.handle;
    authority.handle = (msg) => {
      const out = handle(msg);
      for (const o of out) if (o.t === "applied") rows.push({ client: o.origin, batch: o.batch, ops: o.ops });
      return out;
    };
  };
  persist(hub);

  const members = ["a", "b", "c"].map((name): Member => {
    const transport = hub.createTransport();
    const handed: WireOp[] = [];
    const onOfflineOps = (ops: WireOp[], info: { certain: boolean }) => {
      // the only uncertain case: a restarted server that has no batch of this
      // client at all. This host never deletes rows, so it knows: not sequenced.
      if (!info.certain) expect(rows.some((row) => row.client === name), `seed ${seed}: ${name} has rows, so the answer is certain`).toBe(false);
      handed.push(...ops);
    };
    return { ...connect(hub, makeEditor(doc), name, { transport, onOfflineOps }), transport, handed };
  });
  live.push(...members);
  for (const m of members) await until(() => m.client.getStatus() === "connected", hub);

  let s = seed;
  const rnd = (n: number): number => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return (s >>> 8) % n;
  };
  const down = new Set<Member>();
  const drop = (m: Member) => {
    if (down.has(m)) return;
    m.transport.simulateDisconnect();
    down.add(m);
  };
  const raise = (m: Member) => {
    m.transport.simulateReconnect();
    down.delete(m);
  };
  const typed: string[] = [];

  function edit(m: Member, step: number): void {
    const st = m.editor.getState().store;
    const ids = st.rootIds;
    if (ids.length === 0) return;
    const id = ids[rnd(ids.length)]!;
    const n = contentLength(st.records.get(id)?.content);
    const r = typingOnly ? 0 : rnd(100);
    if (r < 40) {
      const c = String.fromCharCode(0xe000 + step); // private use: unique per step
      typed.push(c);
      type(m.editor, id, rnd(n + 1), c);
    } else if (r < 50 && n > 0) {
      const a = rnd(n);
      m.editor.update((tx) => tx.setMark(id, a, a + 1 + rnd(n - a), { type: "bold" }, rnd(2) === 0));
    } else if (r < 60) m.editor.update((tx) => tx.splitBlock({ blockId: id, offset: rnd(n + 1) }));
    else if (r < 66 && n > 0) {
      const a = rnd(n);
      m.editor.update((tx) => tx.replaceContent(id, a, Math.min(n, a + 1 + rnd(3)), []));
    } else if (r < 74 && ids.length > 1) m.editor.update((tx) => tx.moveBlock(id, null, rnd(ids.length)));
    else if (r < 82 && ids.length > 2) m.editor.update((tx) => tx.removeBlock(id));
    else if (r < 95) m.editor.commands.undo();
    else m.editor.commands.redo();
  }

  for (let step = 0; step < STEPS; step++) {
    const m = members[rnd(members.length)]!;
    const fate = rnd(100);
    if (fate < 10) {
      edit(m, step); // sequenced at once, but the ack (a microtask away) is lost
      drop(m);
    } else if (fate < 18) {
      const send = m.transport.send;
      m.transport.send = (msg) => (msg.t === "ops" ? undefined : send(msg)); // the frame dies with the connection
      edit(m, step);
      drop(m);
      m.transport.send = send;
    } else if (fate < 21) {
      if (rnd(2) === 0) edit(m, step);
      for (const each of members) drop(each);
      let store = fromDoc(normalizeDoc(doc, coreRegistry), coreRegistry);
      for (const row of rows) store = applyWireOps(store, row.ops, coreRegistry).store;
      expect(JSON.stringify(toDoc(store)), `seed ${seed}: replaying the op table differs`).toBe(JSON.stringify(hub.authority!.snapshot().doc));
      const last = new Map(rows.map((row) => [row.client, row.batch]));
      hub.restartAuthority({ registry: coreRegistry, store, version: rows.length, sequenced: last });
      persist(hub);
    } else edit(m, step);
    for (const each of down) if (rnd(4) === 0) raise(each);
    if (rnd(3) === 0) await hub.idle();
    members.forEach(reapply);
  }
  for (const m of down) raise(m);
  for (let i = 0; i < 4; i++) {
    await hub.idle();
    members.forEach(reapply);
  }
  await hub.idle();

  const final = JSON.stringify(toDoc(hub.authority!.getStore()));
  for (const m of members) {
    expect(m.client.isSettled(), `seed ${seed}: ${m.client.clientId} still has pending ops`).toBe(true);
    expect(m.handed, `seed ${seed}: ${m.client.clientId} was left with ops`).toEqual([]);
    expect(docJson(m.editor), `seed ${seed}: ${m.client.clientId} diverged`).toBe(final);
  }
  if (typingOnly) for (const c of typed) expect(final.split(c).length - 1, `seed ${seed}: character of step ${c.charCodeAt(0) - 0xe000}`).toBe(1);
  for (const m of members) m.client.destroy();
}

describe("randomized convergence through the authority", () => {
  it(`${ROUNDS} seeded sessions, three clients, mixed ops: identical documents everywhere`, async () => {
    for (let r = 0; r < ROUNDS; r++) await session(FIRST_SEED + r);
  }, 600_000);

  it(`${ROUNDS} seeded sessions with dropped connections, lost acks and server restarts`, async () => {
    for (let r = 0; r < ROUNDS; r++) await droppingSession(FIRST_SEED + r, false);
  }, 600_000);

  it(`${ROUNDS} typing sessions with the same drops: every character lands exactly once`, async () => {
    for (let r = 0; r < ROUNDS; r++) await droppingSession(FIRST_SEED + r, true);
  }, 600_000);
});
