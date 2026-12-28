// "@jul-editor/plugins/collaboration/server": the part of the collaboration
// plugin a backend needs to host a room. It exports the authority, the wire
// apply/diff functions, the OT transform and the wire validator. It must not
// import React or any module that does (server.test.ts checks the graph).

export { applyPinned, createAuthority, settle } from "./authority.js";
export type { Authority, AuthorityOptions, ClientBatches } from "./authority.js";
export { applyWireOps, diffStores, resolveWireOp } from "./wire.js";
export { transformLists, mapPoint, mapSelectionOver } from "./transform.js";
export { DEFAULT_WIRE_LIMITS, validateWireOps } from "./validate.js";
export type { ValidateWireOptions, WireError, WireErrorCode, WireLimits, WireValidation } from "./validate.js";
export type { CollabMessage, WireOp } from "./types.js";
