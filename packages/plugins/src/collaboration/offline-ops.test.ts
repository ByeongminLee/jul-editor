// @vitest-environment jsdom
// Local ops that cannot be delivered are handed to onOfflineOps, not dropped.
import { afterEach, describe, expect, it } from "vitest";
import { createCollaboration } from "./client.js";
import type { CollabClient, OfflineOpsInfo } from "./client.js";
import { createMemoryHub } from "./memory-transport.js";
import type { MemoryHub, MemoryTransport } from "./memory-transport.js";
import { docJson, docOf, makeEditor, para, text, type, until } from "./test-utils.js";
import type { CollabMessage, WireOp } from "./types.js";
import { coreRegistry } from "@jul-editor/core";
import type { Editor } from "@jul-editor/core";

interface Member {
  editor: Editor;
  client: CollabClient;
  transport: MemoryTransport;
  handed: [WireOp[], OfflineOpsInfo][];
}

const live: Member[] = [];
afterEach(() => {
  for (const m of live.splice(0)) m.client.destroy();
  document.body.innerHTML = "";
});

function member(hub: MemoryHub, name: string): Member {
  const transport = hub.createTransport();
  const editor = makeEditor();
  const handed: Member["handed"] = [];
  const client = createCollaboration(editor, {
    transport,
    user: { id: name, name, color: "#3b82f6" },
    docId: "doc",
    clientId: name,
    joinTimeoutMs: 5,
    heartbeatMs: 60_000,
    presenceThrottleMs: 0,
    onOfflineOps: (ops, info) => handed.push([ops, info]),
  });
  const m = { editor, client, transport, handed };
  live.push(m);
  return m;
}

async function room(hub: MemoryHub, names: string[]): Promise<Member[]> {
  const out: Member[] = [];
  for (const n of names) {
    const m = member(hub, n);
    out.push(m);
    await until(() => m.client.getStatus() === "connected", hub);
  }
  return out;
}

describe("offline ops hand-off", () => {
  it("does not call the callback when nothing is pending", async () => {
    const hub = createMemoryHub();
    const [leader, follower] = await room(hub, ["a", "b"]);
    await hub.idle();
    follower!.transport.simulateDisconnect();
    expect(follower!.client.getStatus()).toBe("disconnected");
    expect(follower!.handed).toEqual([]);
    expect(leader!.handed).toEqual([]);
  });

  it("hands over an op that was sent but not acknowledged when the connection drops", async () => {
    const hub = createMemoryHub();
    const [, follower] = await room(hub, ["a", "b"]);
    type(follower!.editor, "a", 5, "!");
    follower!.transport.simulateDisconnect(); // before the leader's ack can arrive
    expect(follower!.handed).toEqual([]); // held: only the rejoin can tell what became of it
    follower!.client.destroy(); // ...but there will be no rejoin
    expect(follower!.handed).toHaveLength(1);
    const [ops, info] = follower!.handed[0]!;
    expect(ops).toHaveLength(1);
    expect(info).toEqual({ reason: "destroy", inFlight: 1, unsent: 0, certain: false });
  });

  it("hands over edits made while disconnected as unsent", async () => {
    const hub = createMemoryHub();
    const [leader, follower] = await room(hub, ["a", "b"]);
    await hub.idle();
    follower!.transport.simulateDisconnect();
    type(follower!.editor, "a", 0, "offline ");
    expect(follower!.handed).toHaveLength(1);
    expect(follower!.handed[0]![1]).toEqual({ reason: "offline", inFlight: 0, unsent: 1, certain: true });
    expect(leader!.editor.getState().store.records.get("a")?.content?.[0]).toEqual({ type: "text", text: "hello" });
  });

  it("a second drop during rejoin hands over what was edited in the outage and the rejoin replaces the rest", async () => {
    const hub = createMemoryHub();
    const [leader, follower] = await room(hub, ["a", "b"]);
    await hub.idle();
    follower!.transport.simulateDisconnect();
    follower!.transport.simulateReconnect(); // rejoin starts: hello goes out
    follower!.transport.simulateDisconnect(); // ...and the link drops again before the snapshot
    type(follower!.editor, "b", 0, "lost ");
    follower!.transport.simulateReconnect();
    await until(() => follower!.client.getStatus() === "connected", hub);
    await hub.idle();
    const reasons = follower!.handed.map(([, info]) => info.reason);
    expect(reasons).toEqual(["offline"]);
    expect(docJson(follower!.editor)).toBe(docJson(leader!.editor));
  });
});

describe("lost acknowledgement (server authority)", () => {
  const doc = docOf(para("a", "hello"), para("b", "world"));
  const serverHub = () => createMemoryHub({ authority: { registry: coreRegistry, doc } });
  const serverText = (hub: MemoryHub, id = "a") => (hub.authority!.getStore().records.get(id)?.content ?? []).map((i) => (i as { text: string }).text).join("");
  /** Frames of this kind never reach the server until the returned function is called; it returns them. */
  function swallow(t: MemoryTransport, kind: CollabMessage["t"]): () => CollabMessage[] {
    const real = t.send;
    const lost: CollabMessage[] = [];
    t.send = (m) => (m.t === kind ? void lost.push(m) : real(m));
    return () => {
      t.send = real;
      return lost;
    };
  }

  it("a batch that was sequenced is not handed over, later edits are, and nothing is duplicated", async () => {
    const hub = serverHub();
    const [a] = await room(hub, ["a"]);
    type(a!.editor, "a", 5, "!");
    a!.transport.simulateDisconnect(); // the server has the batch, the ack never arrives
    expect(serverText(hub)).toBe("hello!");
    type(a!.editor, "b", 5, "?"); // typed while offline
    expect(a!.handed).toEqual([]);
    a!.transport.simulateReconnect();
    await until(() => a!.client.getStatus() === "connected", hub);
    expect(text(a!.editor, "a")).toBe("hello!");
    expect(a!.handed).toEqual([[[expect.objectContaining({ id: "b", from: 5 })], { reason: "rejoin", inFlight: 0, unsent: 1, certain: true }]]);
    expect(a!.client.isSettled()).toBe(true);
  });

  it("a batch that never arrived is handed over as certain, and its late frame gets a snapshot", async () => {
    const hub = serverHub();
    const [a] = await room(hub, ["a"]);
    const stop = swallow(a!.transport, "ops");
    type(a!.editor, "a", 5, "!");
    const [late] = stop();
    a!.transport.simulateDisconnect();
    a!.transport.simulateReconnect();
    await until(() => a!.client.getStatus() === "connected", hub);
    expect(a!.handed.map(([, info]) => info)).toEqual([{ reason: "rejoin", inFlight: 1, unsent: 0, certain: true }]);
    expect(hub.authority!.handle(late!)).toMatchObject([{ t: "snapshot", to: late!.from, sequenced: 0 }]);
    expect(serverText(hub)).toBe("hello");
    type(a!.editor, "a", 5, "?"); // the next batch goes through
    await hub.idle();
    expect(serverText(hub)).toBe("hello?");
  });

  it("the answer survives a second drop before the snapshot", async () => {
    const hub = serverHub();
    const [a] = await room(hub, ["a"]);
    type(a!.editor, "a", 5, "!");
    a!.transport.simulateDisconnect();
    a!.transport.simulateReconnect();
    a!.transport.simulateDisconnect();
    a!.transport.simulateReconnect();
    await until(() => a!.client.getStatus() === "connected", hub);
    expect(a!.handed).toEqual([]);
    expect(serverText(hub)).toBe("hello!");
  });

  it.each([
    { persisted: true, expected: [] },
    { persisted: false, expected: [{ reason: "rejoin", inFlight: 1, unsent: 0, certain: false }] },
  ])("after an authority restart the answer depends on the persisted batch numbers (persisted: $persisted)", async ({ persisted, expected }) => {
    const hub = serverHub();
    const [a] = await room(hub, ["a"]);
    type(a!.editor, "a", 5, "!");
    a!.transport.simulateDisconnect();
    const { version, doc: saved } = hub.authority!.snapshot();
    hub.restartAuthority({ registry: coreRegistry, doc: saved, version, ...(persisted ? { sequenced: [["a", 1]] as const } : {}) });
    a!.transport.simulateReconnect();
    await until(() => a!.client.getStatus() === "connected", hub);
    expect(a!.handed.map(([, info]) => info)).toEqual(expected);
    expect(text(a!.editor, "a")).toBe("hello!");
  });

  it("a new client that reuses a client id continues its numbering instead of being ignored", async () => {
    const hub = serverHub();
    const [first] = await room(hub, ["a"]);
    type(first!.editor, "a", 5, "1");
    await hub.idle();
    first!.client.destroy();
    const [second] = await room(hub, ["a"]);
    type(second!.editor, "a", 6, "2");
    await hub.idle();
    expect(serverText(hub)).toBe("hello12");
    expect(second!.client.isSettled()).toBe(true);
  });

  it("a refused batch is handed over as certain and the client carries on", async () => {
    const hub = serverHub();
    const [a] = await room(hub, ["a"]);
    hub.restartAuthority({ registry: coreRegistry, doc, limits: { maxStringLength: 40 } });
    type(a!.editor, "a", 5, "x".repeat(50));
    await hub.idle();
    expect(a!.handed.map(([, info]) => info)).toEqual([{ reason: "resync", inFlight: 1, unsent: 0, certain: true }]);
    expect(text(a!.editor, "a")).toBe("hello");
    type(a!.editor, "a", 5, "!");
    await hub.idle();
    expect(serverText(hub)).toBe("hello!");
  });
});

it("takes back a leader's own edit that is over the limit, and hands it to the host", async () => {
  const hub = createMemoryHub();
  const [leader, follower] = await room(hub, ["a", "b"]);
  await hub.idle();
  type(leader!.editor, "a", 0, "x".repeat(200_001));
  await hub.idle();
  expect(leader!.handed).toHaveLength(1);
  expect(leader!.handed[0]![1]).toMatchObject({ reason: "resync", unsent: 1, certain: true });
  expect(docJson(leader!.editor)).toBe(docJson(follower!.editor));
  type(leader!.editor, "a", 0, "ok ");
  await hub.idle();
  expect(text(follower!.editor, "a")).toBe("ok hello");
  expect(docJson(leader!.editor)).toBe(docJson(follower!.editor));
});
