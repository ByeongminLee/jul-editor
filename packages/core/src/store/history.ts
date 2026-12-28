// Undo/redo stack. Depth cap 200, consecutive mergeable commits touching the
// same block within 500ms fold into one entry.

import { coreRegistry } from "../model/builtins.js";
import type { Registry } from "../model/schema.js";
import type { Json } from "../model/types.js";
import { applyOp } from "./ops.js";
import { advance, alignOps, emptyAlign, extend, invert, mapSelection, mergeEdit } from "./rebase.js";
import type { Align, Step } from "./rebase.js";
import { commitPatch } from "./store.js";
import type { EditorState, Op, Store } from "./types.js";

export interface HistoryEntry {
  before: EditorState;
  after: EditorState;
  changedIds: Set<string>;
  /** The ops that turn `after` back into `before`. Without them an undo that
   * meets remote edits falls back to comparing the two documents. */
  inverseOps?: readonly Op[];
}

export interface PushOptions {
  /** The block a typing-style edit targeted -- consecutive pushes with the
   * same blockId (and `mergeable: true`) within the merge window fold together. */
  blockId?: string;
  mergeable?: boolean;
  startsGroup?: boolean;
}

export interface History {
  push(entry: HistoryEntry, opts?: PushOptions): void;
  /** `current` is the document on screen; needed once `rebase` was used. */
  undo(current?: Store): { state: EditorState; changedIds: Set<string> } | null;
  redo(current?: Store): { state: EditorState; changedIds: Set<string> } | null;
  /** a system commit (dispatchSystem -- e.g. an image upload's own
   * completion patch) applies OUTSIDE history, but every undo/redo entry
   * recorded before it stores a whole-state snapshot -- undoing past it and
   * redoing back would otherwise resurrect the block's PRE-patch props (an
   * uploaded image's src reverting to "" forever). Patches `patch` onto
   * `blockId` in every stack entry's `before`/`after` that matches `expected`
   * (both stacks -- an entry already undone into the redo stack must stay
   * patched too), and folds `blockId` into that entry's own `changedIds` so a
   * later renderChanged() picks it up regardless of whether the original
   * edit touched it. A no-op entry (block absent from that snapshot) is left
   * alone. `expected` identifies the source being replaced so older assets are preserved. */
  patchSystemProps(blockId: string, patch: Record<string, Json | undefined>, expected?: Record<string, Json | undefined>): void;
  /** Collaboration seam: remote edits (editor.applyRemote, never pushed as an
   * undo step) must survive a later local undo or redo. They are noted on the
   * newest entry of each stack, so a remote commit costs the size of the blocks
   * it touches, whatever the depth or the document. Undoing that entry then
   * merges instead of restoring its snapshot (rebase.ts), and hands the remote
   * edits down to the entry below, expressed in that entry's document. */
  rebase(steps: readonly Step[]): void;
  clear(): void;
}

const MERGE_WINDOW_MS = 500;

/** One undoable (or redoable) edit: going from `base` to `target` performs it. */
interface StackEntry {
  base: EditorState;
  target: EditorState;
  changedIds: Set<string>;
  /** base -> target, worked out only when a merge needs it */
  align: () => Align;
  /** base -> screen: the remote edits since; null when there were none */
  remote: Align | null;
  /** remote ops on blocks that `base` lacks: they apply once an undo brings the block back */
  orphans: Op[];
  blockId?: string;
  mergeable?: boolean;
  timestamp: number;
}

/** Immutable-copy prop patch of one record inside `store` -- store.ts's
 * commitPatch path-copies the record AND every ancestor up to the root, so a
 * toDoc() call against the patched store (identity-keyed WeakMap cache) never
 * returns a stale cached Doc for an ancestor whose child just changed. A
 * no-op (same `store` back) when `blockId` isn't in this particular snapshot. */
function patchStoreProps(store: Store, blockId: string, patch: Record<string, Json | undefined>, expected: Record<string, Json | undefined>): Store {
  const rec = store.records.get(blockId);
  if (!rec) return store;
  const same = (key: string) => {
    const actual = rec.props[key];
    const prior = expected[key];
    if (key === "src" && (actual === undefined || actual === "") && (prior === undefined || prior === "")) return true;
    return actual === prior;
  };
  if (!Object.keys(expected).every(same)) return store;
  const props = { ...rec.props };
  for (const k of Object.keys(patch)) {
    if (patch[k] === undefined) delete props[k];
    else props[k] = patch[k]!;
  }
  return commitPatch(store, new Map([[blockId, { ...rec, props }]])).store;
}

const lazy = (make: () => Align): (() => Align) => {
  let value: Align | null = null;
  return () => (value ??= make());
};

/** The blocks an op cannot do without. */
function needs(op: Op): string[] {
  if (op.type === "insertBlock") return op.parentId === null ? [] : [op.parentId];
  if (op.type === "moveBlock" && op.newParentId !== null) return [op.id, op.newParentId];
  return [op.id];
}

export function createHistory(cap = 200, registry: Registry = coreRegistry): History {
  let undoStack: StackEntry[] = [];
  let redoStack: StackEntry[] = [];

  function hasRemote(entry: StackEntry): boolean {
    return entry.remote !== null || entry.orphans.length > 0;
  }

  /** Hands remote edits, expressed in `entry.base`, to that entry. */
  function hand(entry: StackEntry | undefined, remote: Align, orphans: readonly Op[]): void {
    if (!entry) return;
    extend((entry.remote ??= emptyAlign()), remote);
    entry.orphans.push(...orphans);
  }

  /** Performs `entry` on `current`; `below` is the entry that comes next in its stack. */
  function perform(entry: StackEntry, current: Store, below: StackEntry | undefined): { state: EditorState; back: StackEntry } {
    const { base, target, changedIds, align } = entry;
    const common = { remote: null, orphans: [], timestamp: Date.now(), blockId: entry.blockId, mergeable: false };
    if (!hasRemote(entry)) return { state: target, back: { ...common, base: target, target: base, changedIds, align: lazy(() => invert(align())) } };

    const merged = mergeEdit(base.store, target.store, current, align(), entry.remote ?? emptyAlign(), registry);
    let { store } = merged;
    const changed = new Set(merged.changedIds);
    const late: Step[] = [];
    const orphans: Op[] = [];
    for (const op of entry.orphans) {
      const ids = needs(op);
      if (!ids.some((id) => merged.restored.has(id)) || !ids.every((id) => store.records.has(id))) {
        orphans.push(op);
        continue;
      }
      const r = applyOp(store, op, registry);
      late.push({ op, before: store, after: r.store });
      store = r.store;
      for (const id of r.changedIds) changed.add(id);
    }
    advance(merged.fromCurrent, late);
    advance(merged.fromTarget, late);
    hand(below, merged.fromTarget, orphans);
    const state = { store, selection: mapSelection(target.selection, merged.fromTarget, store) };
    const back = invert(merged.fromCurrent);
    return { state, back: { ...common, base: state, target: { store: current, selection: base.selection }, changedIds: changed, align: () => back } };
  }

  function step(from: StackEntry[], to: StackEntry[], current: Store | undefined): { state: EditorState; changedIds: Set<string> } | null {
    const entry = from.pop();
    if (!entry) return null;
    if (hasRemote(entry) && !current) throw new Error("history: undo and redo need the current store after a remote edit");
    const { state, back } = perform(entry, current ?? entry.base.store, from[from.length - 1]);
    to.push(back);
    return { state, changedIds: back.changedIds };
  }

  return {
    push(entry, opts = {}) {
      redoStack = []; // a new edit invalidates redo history
      const now = Date.now();
      const { before, after, inverseOps = [] } = entry;
      const align = lazy(() => alignOps(after.store, before.store, inverseOps, registry));
      const last = undoStack[undoStack.length - 1];
      if (last?.mergeable && opts.mergeable && !opts.startsGroup && opts.blockId !== undefined && last.blockId === opts.blockId && now - last.timestamp < MERGE_WINDOW_MS) {
        // remote edits arrived within the burst: move its start past them first
        const start = hasRemote(last) ? perform(last, before.store, undoStack[undoStack.length - 2]).back : null;
        const target = start ? start.base : last.target;
        const older = start ? lazy(() => invert(start.align())) : last.align;
        const merged: StackEntry = {
          ...last,
          base: after,
          target,
          changedIds: new Set([...last.changedIds, ...(start?.changedIds ?? []), ...entry.changedIds]),
          align: lazy(() => {
            const whole = emptyAlign();
            extend(whole, align());
            extend(whole, older());
            return whole;
          }),
          remote: null,
          orphans: [],
          timestamp: now,
        };
        undoStack[undoStack.length - 1] = merged;
        return;
      }
      undoStack.push({ base: after, target: before, changedIds: entry.changedIds, align, remote: null, orphans: [], blockId: opts.blockId, mergeable: opts.mergeable, timestamp: now });
      if (undoStack.length > cap) undoStack.shift();
    },
    undo(current) {
      const result = step(undoStack, redoStack, current);
      // typing right after an undo is a new step, never folded into the entry now on top
      const top = undoStack[undoStack.length - 1];
      if (result && top) top.mergeable = false;
      return result;
    },
    redo: (current) => step(redoStack, undoStack, current),
    patchSystemProps(blockId, patch, expected = {}) {
      for (const entry of [...undoStack, ...redoStack]) patchEntry(entry, blockId, patch, expected);
    },
    rebase(steps) {
      for (const entry of [undoStack[undoStack.length - 1], redoStack[redoStack.length - 1]]) {
        if (!entry) continue;
        const done = steps.filter((s) => s.before !== s.after);
        if (done.length > 0) advance((entry.remote ??= emptyAlign()), done);
        // An op that found no block on screen may be about one I deleted: undoing
        // the delete then shows it too. A removal is left out, so that when two
        // people delete the same block either one's undo brings it back.
        for (const { op, before } of steps) if (op.type !== "removeBlock" && needs(op).some((id) => !before.records.has(id))) entry.orphans.push(op);
      }
    },
    clear() {
      undoStack = [];
      redoStack = [];
    },
  };

  function patchEntry(entry: StackEntry, blockId: string, patch: Record<string, Json | undefined>, expected: Record<string, Json | undefined>): void {
    const base = patchStoreProps(entry.base.store, blockId, patch, expected);
    const target = patchStoreProps(entry.target.store, blockId, patch, expected);
    if (base === entry.base.store && target === entry.target.store) return; // neither snapshot contains this block
    entry.base = { ...entry.base, store: base };
    entry.target = { ...entry.target, store: target };
    entry.changedIds = new Set([...entry.changedIds, blockId]);
  }
}
