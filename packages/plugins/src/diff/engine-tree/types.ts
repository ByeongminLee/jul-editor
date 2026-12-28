import type { Block, Json } from "@jul-editor/core";

export interface PropChange {
  key: string;
  before: Json | undefined;
  after: Json | undefined;
}

export type InlineOp = [-1 | 0 | 1, string];

export interface DiffNode {
  status: "same" | "insert" | "delete" | "modify" | "move";
  id: string;
  type: string;
  /** Set only when the block's type changed. */
  before?: string;
  after?: string;
  /** Character-diff ops over the flattened (mentions -> U+FFFC) inline text. */
  inline?: InlineOp[];
  /** Text identical but marks (or a mention/generic inline's attrs) differ. */
  formatChanged?: boolean;
  formatRanges?: [number, number][];
  props?: PropChange[];
  /** Old position, set only when status is 'move'. */
  from?: { parentId: string | null; index: number };
  children: DiffNode[];
  /** Subtree hash matched on both sides -- children were not descended into. */
  collapsed?: boolean;
}

export interface DiffStats {
  inserted: number;
  deleted: number;
  modified: number;
  moved: number;
  unchanged: number;
}

export interface DiffTree {
  root: DiffNode[];
  stats: DiffStats;
}

export interface NodeInfo {
  block: Block;
  parentId: string | null;
  index: number;
}

export interface InlineDiffResult {
  ops: InlineOp[];
  formatChanged?: boolean;
  formatRanges?: [number, number][];
}
