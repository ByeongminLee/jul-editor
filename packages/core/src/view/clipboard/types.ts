import type { PasteUrlInterceptor } from "../embed-paste.js";
import type { Registry } from "../../model/schema.js";
import type { Block, Doc } from "../../model/types.js";
import type { EditorState, Selection } from "../../store/types.js";
import type { Transaction, TransactionResult } from "../../store/transaction.js";
import type { MarksRef } from "../marks.js";
import type { PendingUpload } from "../../clipboard";
import type { UploadFn, UploadRegistry, PendingUploadInfo } from "../upload.js";

export interface ClipboardDeps {
  root: HTMLElement;
  registry: Registry;
  getState: () => EditorState;
  /** The history-recording dispatch (typing/deleting go through the same one
   * everywhere else in the view) -- used for the actual doc-content changes
   * a paste/drop makes. */
  runDispatch: (build: (tx: Transaction) => Transaction) => TransactionResult;
  /** A SEPARATE dispatch that updates state (and re-renders) WITHOUT pushing
   * a new undo step -- an upload's own completion patches `src`/`assetId`
   * onto the block the insertion already made undoable; undoing once must
   * remove the whole image, not leave an "empty src" ghost behind as a
   * second undo step. createEditor supplies its own history-skipping
   * version (see editor.ts's `dispatchSystem`); a bare createView falls back
   * to `runDispatch` (it has no history to protect either way). */
  runDispatchSystem: (build: (tx: Transaction) => Transaction) => TransactionResult;
  onUpload?: UploadFn;
  uploadMode?: "immediate" | "deferred";
  createFileBlock?: (file: File) => Block | null;
  rehostExternalImages?: (url: string) => Promise<{ src: string; assetId?: string }>;
  /** cleared to `[]` right after a paste-autolink so text typed
   * immediately after isn't swallowed into the link (same non-inclusive
   * convention as inputRules.ts's own inline `code`/autolink rules). */
  marksRef: MarksRef;
  pasteUrlInterceptors?: ReadonlySet<PasteUrlInterceptor>;
}

export interface ClipboardHandle {
  uploadRegistry: UploadRegistry;
  retryUpload(blockId: string): void;
  insertFiles(files: File[]): string[];
  attachUpload(blockId: string, file: File): boolean;
  uploadPending(): Promise<{ uploaded: string[]; failed: string[] }>;
  getPendingUploads(): PendingUploadInfo[];
  destroy(): void;
}

/** Where a paste/drop's fragment blocks (and any file-derived image blocks)
 * get inserted: either "replace the current selection" (paste, and a drop
 * that landed on real text) or "insert as fresh siblings right after this
 * block id" (a drop that landed in the gap between/around blocks, or on a
 * void: a drop between blocks inserts after the nearest
 * block). The latter is a plain sibling insert, deliberately NOT routed
 * through Transaction.pasteFragment's selection-shaped merge rules (those
 * are for "replace what's selected", not "insert after, touching nothing
 * else" -- reusing them here would incorrectly splice into whatever
 * block/point happens to sit right after the target instead of leaving it
 * alone). */
export type InsertionTarget = { at: Selection } | { afterBlockId: string };

/** Inserts a fragment (plus any files) at `target`; the insert group's insertFragmentAndUploads. */
export type InsertFragmentFn = (target: InsertionTarget, fragment: Doc, pendingUploads: PendingUpload[], files: File[]) => void;
