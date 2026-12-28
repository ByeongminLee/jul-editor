// Public editor types (Editor, CreateEditorOptions, EditorPlugin, BlockTypeInfo) plus the internal
// runtime and command-context shapes shared by the editor sub-modules.

import type { TextAlign } from "../../model/canonical.js";
import type { PasteUrlInterceptor } from "../embed-paste.js";
import type { Registry } from "../../model/schema.js";
import type { Block, Doc, Json, Mark } from "../../model/types.js";
import type { History } from "../../store/history.js";
import type { MoveBlockTarget, Transaction, TransactionResult } from "../../store/transaction.js";
import type { EditorState, Op, Selection } from "../../store/types.js";
import type { Extensions } from "../interaction.js";
import type { InputRuleEntry } from "../input-rules.js";
import type { Highlighter } from "../highlight.js";
import type { Decoration } from "../inline-decorations.js";
import type { Keymap } from "../keymap.js";
import type { MarksRef } from "../marks.js";
import type { RenderVoidFn } from "../render.js";
import type { SuggestionConfig, SuggestionHandle } from "../suggestion.js";
import type { UploadFn, UploadState, PendingUploadInfo } from "../upload.js";
import type { View } from "../types.js";

export interface BlockTypeInfo {
  type: string;
  /** Every schema-declared prop, at its effective (default-filled) value. */
  props: Record<string, Json>;
}

export interface CreateEditorOptions {
  element: HTMLElement;
  registry: Registry;
  defaultValue: Doc;
  renderVoid?: RenderVoidFn;
  /** Mod+K's link-URL prompt ("injectable ... default
   * window.prompt"). Returning null cancels; the returned href still goes
   * through sanitizeUrl before being stored. */
  onLinkRequest?: (currentHref: string | null) => Promise<string | null>;
  /** Pasted/dropped image files (and pasted `data:` images) are uploaded
   * through this hook -- see view/clipboard.ts/upload.ts. */
  onUpload?: UploadFn;
  /** Deferred mode previews locally; uploadPending() flushes files before saving JSON. */
  uploadMode?: "immediate" | "deferred";
  /** Opt in to non-image files; register the returned block type in the registry. */
  createFileBlock?: (file: File) => Block | null;
  /** A pasted external (http/https) `<img>`'s src is kept as-is by default;
   * this optionally re-hosts it once the image is already in the doc. */
  rehostExternalImages?: (url: string) => Promise<{ src: string; assetId?: string }>;
  /** a text block's placeholder text, written as `data-placeholder`
   * on its content element -- see view/render.ts's EMPTY_ATTR/FOCUSED_ATTR
   * doc comments for the CSS recipe a host uses to actually show it. */
  placeholder?: string | ((block: Block) => string);
  /** Start read-only: typing, paste, drop, undo/redo and every document edit are refused, while
   * selection, copy, links and `applyRemote`/`setDoc` still work. See Editor.setReadOnly. */
  readOnly?: boolean;
}

export interface EditorPlugin {
  keymap?: Keymap;
  inputRules?: InputRuleEntry[];
  suggestions?: SuggestionConfig[];
  onCommit?: (info: { state: EditorState; changedIds: Set<string> }) => void;
}

export const DEFAULT_KEYMAP_PRIORITY = -Infinity;

export interface Editor {
  /** The contenteditable root supplied at creation, for UI tied to this editor. */
  getRoot(): HTMLElement;
  getDoc(): Doc;
  setDoc(doc: Doc): void;
  getState(): EditorState;
  /** The schema registry this editor was created with (collaboration needs it
   * to replay ops against a shadow store without being handed it twice). */
  getRegistry(): Registry;
  /** Applies ops that originated elsewhere (a collaborator, a server push) as
   * a SYSTEM commit: never pushed to undo history (a local undo must not
   * revert someone else's edit), noted in history so that a later undo/redo
   * works around the remote edit (store/history.ts `rebase`), and
   * `on("change")` listeners get `{ remote: true }` as a second argument so
   * a sync layer can tell it apart from a local edit. `opts.mapSelection`
   * lets the caller transform the local selection over the ops (e.g. shift
   * a caret right when a collaborator typed before it). The DOM selection is
   * only rewritten when this editor already has focus. Ops that no longer
   * apply (unknown ids, schema rejection) are skipped like any op. */
  applyRemote(ops: Op[], opts?: { mapSelection?: (selection: Selection | null) => Selection | null }): { changedIds: Set<string> };
  /** `opts.mergeable` opts THIS call into the same same-block/500ms merge
   * window typing already gets (history.ts) -- only when every resulting op
   * is a same-block `setProps` patching the same prop keys (a structural op,
   * or a patch touching different keys, always starts a fresh undo step
   * regardless). Off by default so every existing caller (toolbar commands,
   * `commands.*`) keeps its current one-call-one-undo-step behavior; a void
   * renderer's own per-keystroke `updateProps` (caption/alt/embed-title) is
   * the intended use (see react's VoidPortal). */
  update(build: (tx: Transaction) => Transaction, opts?: { mergeable?: boolean }): TransactionResult;
  /** `"change"`/`"selection"` fire after every commit. `"marks"` fires when
   * the pending stored marks (`commands.toggleMark`/Mod+B with a collapsed
   * caret) change WITHOUT a commit -- they live outside EditorState, so a
   * UI showing `getActiveMarks()` (a pressed Bold button) subscribes to it
   * to stay in sync. */
  on(event: "change" | "selection" | "marks", listener: (state: EditorState, meta?: { remote: boolean }) => void): () => void;
  /** Fires whenever a block's getUploadState(blockId) would return something
   * new (start/success/failure) -- upload status is transient view-layer
   * state, not part of EditorState, so it never flows through `on("change")`.
   * A React (or other) consumer's re-render seam for e.g. an image's
   * uploading/error UI. */
  onUpload(listener: (blockId: string) => void): () => void;
  commands: {
    undo(): void;
    redo(): void;
    toggleMark(markType: string, attrs?: Record<string, Json>): void;
    /** Replaces a mark of the same kind in the selection or stored marks. */
    setMark(mark: Mark): void;
    /** Removes the given kinds from the selection or stored marks. */
    unsetMark(types: string | readonly string[]): void;
    /** Aligns selected text blocks or cells. Left clears the property. */
    setTextAlign(align: TextAlign): void;
    /** Links a selection, edits the current link or inserts a new one. */
    setLink(href: string, text?: string): void;
    setBlockType(blockType: string, props?: Record<string, Json>): void;
    insertBlock(block: Block): void;
    indent(): void;
    outdent(): void;
    /** inserts a fresh rows x cols table after the current selection's
     * block (or at the doc's end, same placement rule as insertBlock), caret
     * in its first cell. */
    insertTable(rows: number, cols: number, opts?: { headerRow?: boolean }): void;
    /** Every method below resolves its own row/column/table context from the
     * current selection (a caret inside a tableCell, or a cells rectangle) --
     * a no-op when the selection isn't inside a table at all. */
    addRowBefore(): void;
    addRowAfter(): void;
    addColumnBefore(): void;
    addColumnAfter(): void;
    deleteRow(): void;
    deleteColumn(): void;
    deleteTable(): void;
    toggleHeaderRow(): void;
    /** Table display toggles (current table). Row numbers, sticky header row, sticky first column. */
    toggleRowNumbers(): void;
    toggleStickyHeader(): void;
    toggleStickyFirstColumn(): void;
    /** Sets the palette background of the current cell, or of every cell in the current `cells`
     * rectangle. `null` or "default" clears it. A no-op outside a table or for a color not in the palette. */
    setCellBackground(color: string | null): void;
    /** Sets the current table's column width in px (clamped to 48..1200). One call is one undo step;
     * the react drag handle calls it once on release. A no-op outside a table or for a spanned top-row column. */
    setColumnWidth(col: number, px: number): void;
    /** Clears every column width of the current table (automatic layout again). */
    resetColumnWidths(): void;
    /** merges the current `cells` selection's rectangle into one cell;
     * a no-op when the selection isn't a `cells` rectangle, or the rectangle
     * is non-rectangular/already a single cell. */
    mergeCells(): void;
    /** splits the cell the current selection is in back into its own
     * 1x1 cells; a no-op when it isn't merged. */
    splitCell(): void;
    /** reorders the current cell's own row/column one step up/down or
     * left/right; a no-op outside a table, at an edge, or across a merge. */
    moveRowUp(): void;
    moveRowDown(): void;
    moveColumnLeft(): void;
    moveColumnRight(): void;
  };
  /** Extension points. */
  registerKeymap(keymap: Keymap, opts?: { priority?: number }): () => void;
  registerInputRule(rule: InputRuleEntry): () => void;
  registerSuggestion(config: SuggestionConfig): SuggestionHandle;
  /** Types a trigger at the caret and reports whether a suggestion opened. */
  openSuggestion(char: string): boolean;
  /** Handles bare URLs in this editor before global interceptors. */
  registerPasteUrlInterceptor(fn: PasteUrlInterceptor): () => void;
  use(plugin: EditorPlugin): () => void;
  getActiveMarks(): Mark[];
  /** False when a mark command has nothing to format: no selection, a block selection, or a selection
   * only inside blocks that hold no marks (a codeBlock). True for a cells rectangle (every selected
   * cell is formatted). Toolbars disable their Bold/Italic/... buttons with it. */
  canApplyMarks(): boolean;
  /** Type + effective props of the block(s) touched by the current selection,
   * or null when there's no selection or the touched blocks don't all agree
   * (mixed types, or the same type with different prop values) -- for a
   * toolbar (e.g. @jul-editor/react) to reflect "heading level 2" vs a disabled/
   * indeterminate state, without re-deriving this from the store itself. */
  getBlockType(): BlockTypeInfo | null;
  getCaretRect(): DOMRect | null;
  getSelectionRect(): DOMRect | null;
  /** The block at a viewport point, or the nearest block when the point is
   * inside this editor's padding/gaps. Outside its canvas returns null.
   * A tableRow/tableCell resolves to its whole table. */
  getBlockAtPoint(x: number, y: number): { id: string; rect: DOMRect } | null;
  /** A block's current wrapper rect, or null once it's no longer rendered
   * (e.g. removed by a concurrent edit mid-drag). */
  getBlockRect(id: string): DOMRect | null;
  /** reparents/reorders `id` to sit before/after `target`'s
   * block or nested as its last child -- one undo step, selection left on the
   * moved block afterward (block selection). A silent no-op when the move is
   * invalid: dropping onto itself, into its own descendant, or somewhere its
   * schema doesn't admit it (e.g. into a codeBlock). */
  moveBlockTo(id: string, target: MoveBlockTarget): void;
  /** the multi-block-selection drag case -- moves every id in
   * `ids` (already in doc order) to land consecutively at `target`, in
   * order, as ONE undo step (not one per id). The first id goes to `target`
   * itself; each following id chains as "right after the previous one",
   * reproducing their original relative order regardless of whether
   * `target` sits above or below them. Ends with a block selection on the
   * whole moved set. An id whose own move is invalid is silently skipped
   * (same per-id rule as moveBlockTo) without aborting the rest. */
  moveBlocksTo(ids: string[], target: MoveBlockTarget): void;
  moveSelectedBlocks(ids: string[], dir: 1 | -1): boolean;
  /** Transient (non-doc-model) upload status for a pasted/dropped image block. */
  getUploadState(blockId: string): UploadState | undefined;
  /** Re-attempts a failed upload with the same File. */
  retryUpload(blockId: string): void;
  /** Shared file-input/paste/drop insertion path. Returns inserted block IDs. */
  insertFiles(files: File[]): string[];
  /** Stages `file` as the pending upload of an image/file block that is already in the doc, for
   * example one that fromHTML returned with an empty src and a `pendingUploads` entry (a data:
   * image) after the host loaded that doc with setDoc. The block previews the file at once and
   * uploads like insertFiles: now ("immediate") or on uploadPending() ("deferred"). Returns false
   * when the block does not exist or there is no upload path (no onUpload, not deferred). */
  attachUpload(blockId: string, file: File): boolean;
  getUploadPreview(blockId: string): string | undefined;
  getPendingUploads(): PendingUploadInfo[];
  /** Flush queued/error/in-flight uploads. Save the latest document only when failed is empty. */
  uploadPending(): Promise<{uploaded: string[]; failed: string[]}>;
  /** P2: syntax-highlights every codeBlock (CSS Custom Highlight API, view/
   * highlight.ts -- a no-op in an unsupported browser). Replaces any
   * previously registered highlighter; the returned unregister clears
   * highlighting entirely (only meaningful if nothing else re-registered
   * since). */
  registerHighlighter(highlighter: Highlighter): () => void;
  /** View-only inline decorations (range highlights and DOM widgets) grouped by `key`: an empty
   * list clears that key. Never enters the model, undo history or serialization, and is safe for
   * IME/selection (see view/inline-decorations.ts). */
  setDecorations(key: string, decorations: readonly Decoration[]): void;
  getDecorations(key: string): readonly Decoration[];
  /** Switches read-only on or off without recreating the editor or losing its document, history or
   * selection. While on, every edit is refused at dispatch (a rejected transaction leaves the state
   * and history untouched). Turning it on first lands any composition in progress. */
  setReadOnly(readOnly: boolean): void;
  isReadOnly(): boolean;
  destroy(): void;
}

/** Mutable runtime of one createEditor call. Factories read `rt.state` at call time, never a copy. */
export interface EditorRuntime {
  state: EditorState;
  /** Mirrored here (not only on the view) so the dispatch path reads one plain flag. */
  readOnly: boolean;
  /** true only while applyRemote's own view.setState runs, so on("change") listeners can tell a remote commit apart. */
  applyingRemote: boolean;
  /** The selection the pending stored marks were set at (see editor.ts). */
  storedAt: Selection | null;
  /** true while the stored-marks reset commit runs (its own emit covers listeners). */
  inCommit: boolean;
}

/** What the text and table command factories need from createEditor. */
export interface EditorCommandCtx {
  element: HTMLElement;
  registry: Registry;
  rt: EditorRuntime;
  history: History;
  getView: () => View;
  extensions: Extensions;
  marksRef: MarksRef;
  commitAndSync: (build: (tx: Transaction) => Transaction, opts?: { mergeable?: boolean }) => TransactionResult;
}
