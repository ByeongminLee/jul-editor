// The collaboration client: glue between one Editor and one CollabTransport.
//
//   local edit  -> store diff -> wire ops -> (leader: sequence now | follower:
//                  inflight/buffer -> authority) -> everyone applies in `seq` order
//   remote op   -> shadow `confirmed` store (the replayed sequence) + rebase of
//                  my unacknowledged ops (OT) + editor.applyRemote (no undo entry)
//
// Convergence argument (honest version):
//  1. Every client applies the identical sequenced stream to an identical
//     starting snapshot with the same deterministic applyOp, so `confirmed`
//     stores are equal at equal `version` (this does not depend on the OT).
//  2. The display store is `confirmed` + my pending ops, rebased by OT. When
//     the pending queue drains, the display is compared with `confirmed` and
//     repaired by applying their diff (stats.repairs). So at quiescence every
//     editor shows exactly the authority's document, even if a prediction was
//     imperfect. The OT therefore only affects intention preservation and
//     flicker while edits are in flight, never final convergence.
//
// Limits: see README.md (offline edits, no end-to-end undo transform, leader
// election is best effort for the serverless transports).

export { createCollaboration } from "./client/create.js";
export type { CollaborationOptions, OfflineOpsReason, OfflineOpsInfo, CollabClientStats, CollabClient } from "./client/types.js";
