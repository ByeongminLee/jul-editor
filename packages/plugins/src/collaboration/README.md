# Collaboration plugin (`@jul-editor/plugins/collaboration`)

Real-time co-editing for a JulEditor, built on the core's op model (no Yjs).
The host app only supplies a transport.

```tsx
import { CollabAvatars, createBroadcastChannelTransport, useCollaboration } from "@jul-editor/plugins/collaboration";

const transport = createBroadcastChannelTransport(); // module scope: must be stable
const user = { id: "u1", name: "Ada", color: "#3b82f6" };

function Page({ editor }) {
  const { status, peers } = useCollaboration(editor, { transport, user, docId: "page-1" });
  return <CollabAvatars peers={peers} />; // remote carets are drawn automatically
}
```

Vanilla: `createCollaboration(editor, { transport, user, docId })` returns a client
(`getStatus`, `getPeers`, `subscribe`, `destroy`, ...); `attachRemoteCursors(editor, client)` draws carets.

## Transports (the only host-supplied piece)

`CollabTransport` = `connect(docId, clientId)`, `send(message)`, `onMessage(handler)`, `disconnect()`
and optional `onStatus`, plus `authority: "peer" | "server"`. All messages are JSON.

| transport | use | authority |
|---|---|---|
| `createBroadcastChannelTransport()` | tabs of one browser, demos | peer (a leader tab sequences) |
| `createMemoryHub().createTransport()` | tests, two editors in one page | peer, or server-style with `{ authority }` |
| `createWebSocketTransport({ url })` | example adapter, NOT tested against a real server | server |

Writing your own (SSE, WebRTC, Socket.IO, ...) is ~40 lines: broadcast `send` to the other
members of the room, in order, and report incoming messages. For `authority: "server"` the
backend must host `createAuthority({ registry, doc })` per room: forward received messages to
`authority.handle(msg)`, broadcast the returned messages (`applied` to everyone, `snapshot`
is addressed with `to`), relay `hello/welcome/presence/leave` to the other sockets, and
persist what "What the host persists" lists. See the header of `websocket-transport.ts`.

## Server hosts

A backend imports `@jul-editor/plugins/collaboration/server` instead of the main entry. It exports
`createAuthority`, the wire apply/diff functions, the transform and `validateWireOps`, and never loads React.
The authority refuses untrusted batches (unknown block, mark or inline types, unsafe `href`/`url`/`src`,
and batches over the `limits` caps) by returning a snapshot to the sender.

## Offline ops (`onOfflineOps`)

Nothing a client could not deliver is dropped silently. `onOfflineOps(ops, info)` receives:

| reason | when | ops |
|---|---|---|
| `offline` | a local edit while not connected, with no batch in flight | the edit |
| `rejoin` | the snapshot after a reconnect replaces the document | the batch in flight if it was not sequenced, then everything edited after it |
| `resync` | the snapshot after a gap or a refused batch replaces the document | same |
| `disconnect` | the transport drops while edits are queued and none is in flight | the queue |
| `destroy` | `client.destroy()` | whatever was still pending |

The callback is not called when nothing is pending. `info` is `{ reason, inFlight, unsent, certain }`:
the first `inFlight` ops were sent, the other `unsent` ones never were.

**Lost acknowledgements.** When the connection drops with a batch in flight, the client cannot know whether
the server has it. It holds that batch, and edits made after it, until the rejoin snapshot arrives. The
snapshot says which of the client's batches were sequenced: an applied batch is dropped (it is in the
document already), a missing one is handed over with `certain: true` and can be reapplied without
duplicating anything. The authority also closes the numbers it answered about, so a late frame of the dead
connection is ignored. `certain: false` means nobody could tell about the `inFlight` ops: the client
was destroyed before the answer, or the authority restarted and has no batch number for this client.
Held edits live in memory only, so call `client.destroy()` on `pagehide` if they must be saved.

### What the host persists

Save one row per `applied` message, before broadcasting it: `seq`, `origin` (the client id), `batch`, and
`ops` from that message (not the ops as received: the authority rebases them and fixes generated ids).
After a restart, rebuild the document up to `seq` and pass the highest batch per client:

```ts
// select client_id, max(batch) from page_ops where page_id = $1 group by client_id
createAuthority({ registry, store, version: seq, sequenced: [["client-1", 42], ["client-2", 7]] });
```

- The row and the document must agree. A batch missing from the rebuilt document must be missing from
  `sequenced` too, which one table for both gives for free.
- `handle` can return an `applied` for a `sync-request` too (origin: the authority's id): the repair of a
  document that concurrent edits left empty or with a broken table. Save and broadcast it like any other.
- Rebuild with `fromDoc` and `applyWireOps` and pass `store`. Passing `doc` normalizes it, and a repair made
  there gets ids that are not in your table.
- When old rows are deleted, keep the newest row of each client, or accept `certain: false` for a client
  that returns later.
- `message.from` must be the client id bound to that connection. Server-made edits use an id of their own.

Reapplying (after the room's snapshot has arrived): for each op, `resolveWireOp(editor.getState().store, op)`
returns the core `Op` for the current document (or `null` when it no longer fits), and the
matching `Transaction` method inside `editor.update` applies it as a normal, sent edit:
`insertBlock`, `removeBlock`, `moveBlock`, `setProps`, `setType`, `replaceBlock`, `replaceContent`, `setMark`.
Apply them in the order given. `convergence.test.ts` has a complete example (`reapply`).

## Marks

`setMark` adds or removes one mark on `[from, to)` of one block without deleting the text. A mark-only
change is sent as `setMark`, never as delete and reinsert. Typing concurrent with a mark follows one rule
for both arrival orders: text typed strictly inside the range takes the mark, text typed at either edge
does not.

## How sync works

1. **Local edit -> wire ops.** Any store change (typing, commands, undo, setDoc) is turned into
   ops by diffing the before/after stores (`wire.ts`). Text becomes minimal insert/delete atoms,
   block insert/move use sibling anchors (`after`/`before` ids) instead of indexes.
2. **Sequencing.** One authority (server, or an elected leader tab) assigns a total order
   `seq` to batches. A batch sent against `base` is rebased over batches sequenced after
   `base` (`transform.ts`: insert/delete OT for text offsets; last-write-wins for props/type/move;
   edits to a replaced or removed block are dropped).
3. **Optimistic client.** One batch in flight, further edits buffered. Incoming remote batches
   transform both and are applied with `editor.applyRemote` (core): never an undo entry,
   caret mapped, DOM selection untouched unless focused.
4. **Late joiners** send `sync-request`; the authority answers with a snapshot (doc + version).
5. **Undo/redo** stay local: an undo that meets remote edits takes my edit back out of the
   current document (a three-way merge, core `store/rebase.ts`), so it does not revert a collaborator's. This includes remote ops that
   change nothing on my screen, such as typing in a block I just deleted: undoing the delete shows that text.
   If two people delete the same block, either one's undo brings it back, once.

### Guarantees

- Every client replays the same sequenced stream into a shadow store. When a client's pending
  queue drains, its editor is compared with that store and repaired by the diff if a
  prediction was off (`client.stats.repairs`). So **at quiescence all editors show exactly
  the authority's document**, independent of OT quality. OT only preserves intent and avoids
  flicker while edits are in flight (the text OT is fuzz-tested for TP1).
- Concurrent edits to different blocks, block inserts/deletes/moves and typing in one block
  all converge (see `sync.test.ts`, including a randomized soak).

### Limits (be honest with users)

- **Offline edits are not merged.** While `status !== "connected"` local edits are not
  sent; on (re)join the room's snapshot replaces the local document. A CRDT (Yjs) would
  merge them; this design does not. Instead the unsent ops are handed to the host (below).
- **Serverless leader election is best effort** (BroadcastChannel, memory): lowest client id
  among synced peers, heartbeat expiry after ~3.5 heartbeats, no persistence once all tabs close.
  A hand-off while a batch is in flight resends it; delivery is assumed reliable and ordered.
  For production use a server authority.
- **Undo where a collaborator edited the same text**: their text stays, what I deleted comes back,
  what they deleted stays deleted. When the characters around an edit are gone too, its exact place
  is a guess: text typed at the seam of two merged blocks may end up in either one, text that comes
  back may miss a mark they set across the gap, and a block I split off can stay behind empty if
  they removed the block it came from.
- A collaborator's text typed *inside* a range you delete survives (insert beats delete); a
  concurrent move/props/type change on the same block resolves last-write-wins by sequence order.
- Block/cell selections are not shared, only text carets and ranges.
- The diff is O(records) per local commit (same order as the core's own commit copy).
- The default authority document (no `doc` given) is one empty paragraph with id `root`.
