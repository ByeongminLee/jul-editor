import { fromMarkdown } from "@jul-editor/core/serde";
import type { Block, Doc } from "@jul-editor/core";
import { splitStable } from "./block-splitter.js";
import { repairTail } from "./repair.js";

export interface Snapshot {
  blocks: Block[];
  stableCount: number;
  version: number;
}

/** One committed slice of the text, kept so that it can be parsed again when a label it uses is defined. */
interface Segment {
  text: string;
  blocks: Block[];
  labels: Set<string>;
}

/** Text that defines labels, and the number of blocks it parses to. */
interface DefinitionSource {
  text: string;
  count: number;
  order: number;
}

// Ends any list in the definition text, so that the text after it cannot continue that list.
const SEPARATOR = "\n\n<!-- -->\n\n";

/** Position based ids: the server and the browser agree, and a block keeps its id while it grows. */
export function withStreamIds(blocks: Block[], first = 0, prefix = "stream-"): Block[] {
  return blocks.map((block, index) => {
    const id = `${prefix}${first + index}`;
    return block.children ? { ...block, id, children: withStreamIds(block.children, 0, `${id}-`) } : { ...block, id };
  });
}

// Same folding as the Markdown parser, so that a reference and its definition meet.
function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase().toUpperCase().toLowerCase();
}

/** Every bracketed text that may be a reference label. Extra entries only cost a parse. */
function labelsOf(text: string): Set<string> {
  const labels = new Set<string>();
  if (!text.includes("[")) return labels;
  // A label may span lines, also inside a quote.
  for (const m of text.replace(/\n[ \t>]+/g, "\n").matchAll(/\[((?:\\[\s\S]|[^[\]\\])+)\]/g)) {
    labels.add(normalizeLabel(m[1]!));
    // Table cells drop the backslash of an escaped pipe before links are read.
    if (m[1]!.includes("\\|")) labels.add(normalizeLabel(m[1]!.replace(/\\\|/g, "|")));
  }
  return labels;
}

// The core parser appends an empty paragraph when a table, rule or definition ends the input.
// That end-of-input artifact is dropped here so that a snapshot matches finish() exactly.
function parse(text: string): { blocks: Block[]; defined: string[] } {
  if (!text.trim()) return { blocks: [], defined: [] };
  const { doc, lossy } = fromMarkdown(text);
  const last = doc.blocks[doc.blocks.length - 1];
  const empty = last && last.type === "paragraph" && (!last.content || last.content.length === 0);
  return {
    blocks: empty ? doc.blocks.slice(0, -1) : doc.blocks,
    // The parser reports each definition it reads as "def:<label>".
    defined: lossy.filter((entry) => entry.type === "def").map((entry) => entry.blockId.slice("def:".length)),
  };
}

export class StreamingDoc {
  private full = "";
  private segments: Segment[] = [];
  private stable: Block[] = [];
  private pending = "";
  // The first definition of a label wins. Definitions stay in their Markdown context.
  private definitions = new Map<string, DefinitionSource>();
  private version = 0;

  append(chunk: string): Snapshot {
    this.full += chunk;
    this.pending += chunk;
    const { stable, tail } = splitStable(this.pending);
    this.pending = tail;
    if (stable) this.commit(stable);
    const tailBlocks = this.parseTail();
    return { blocks: this.stable.concat(tailBlocks), stableCount: this.stable.length, version: ++this.version };
  }

  /** Parse of the complete text, identical to fromMarkdown on the whole document. */
  finish(): Doc {
    return fromMarkdown(this.full).doc;
  }

  reset(): void {
    this.full = "";
    this.segments = [];
    this.stable = [];
    this.pending = "";
    this.definitions.clear();
    this.version = 0;
  }

  private commit(text: string): void {
    const labels = labelsOf(text);
    const { blocks, defined } = this.parseWithDefinitions(text, labels);
    const added = defined.filter((label) => !this.definitions.has(label));
    if (added.length > 0) {
      const source = { text: text + SEPARATOR, count: parse(text + SEPARATOR).blocks.length, order: this.segments.length };
      for (const label of added) this.definitions.set(label, source);
      this.resolveEarlier(added);
    }
    const segment = { text, labels, blocks: withStreamIds(blocks, this.stable.length) };
    this.segments.push(segment);
    this.stable = this.stable.concat(segment.blocks);
  }

  /** Parses the segments that use a newly defined label again. Blocks that come out the same keep their object. */
  private resolveEarlier(added: string[]): void {
    let changed = false;
    let first = 0;
    for (const segment of this.segments) {
      if (added.some((label) => segment.labels.has(label))) {
        const old = segment.blocks;
        const blocks = withStreamIds(this.parseWithDefinitions(segment.text, segment.labels).blocks, first);
        segment.blocks = blocks.map((block, i) => (JSON.stringify(block) === JSON.stringify(old[i]) ? old[i]! : block));
        changed = true;
      }
      // Resolving a link never changes the number of blocks, so later segments keep their ids.
      first += segment.blocks.length;
    }
    if (changed) this.stable = this.segments.flatMap((segment) => segment.blocks);
  }

  private parseWithDefinitions(text: string, labels = labelsOf(text)): { blocks: Block[]; defined: string[] } {
    const sources = new Set<DefinitionSource>();
    for (const label of labels) {
      const source = this.definitions.get(label);
      if (source) sources.add(source);
    }
    if (sources.size === 0) return parse(text);
    const used = [...sources].sort((a, b) => a.order - b.order);
    const { blocks, defined } = parse(used.map((source) => source.text).join("") + text);
    return { blocks: blocks.slice(used.reduce((sum, source) => sum + source.count, 0)), defined };
  }

  private parseTail(): Block[] {
    return withStreamIds(this.parseWithDefinitions(repairTail(this.pending)).blocks, this.stable.length);
  }
}
