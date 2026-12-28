// Higher-level edit helpers, each expressed as a sequence of the 6 primitive
// Ops (ops.ts) computed against the CURRENT store snapshot. A transaction
// applies the returned ops one at a time (transaction.ts), so op N+1 only
// ever needs to reference blocks by id -- never by a position that an earlier
// op in the same sequence might have shifted.
export * from "./edits/insert-text.js";
export * from "./edits/delete-range.js";
export * from "./edits/split-merge.js";
export * from "./edits/indent.js";
export * from "./edits/marks.js";
export * from "./edits/block-type.js";
export * from "./edits/fragment.js";
