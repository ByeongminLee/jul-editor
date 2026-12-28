// Highlight perf gates: jul-editor's own TypeScript lexer vs the lowlight
// (highlight.js) wrapper, full highlight of a generated 3000-line TS-like
// source, plus an incremental single-char edit through a keyed jul highlighter.
import assert from "node:assert/strict";
import { createJulHighlighter } from "../../packages/plugins/src/highlights/highlighter.ts";
import { createLowlightHighlighter } from "../../packages/plugins/src/code/highlighter.ts";

const LINE_COUNT = 3000;
const LOWLIGHT_BUDGET_MS = 2000;
const INCREMENTAL_BUDGET_MS = 5;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Each unit is a small, self-contained TS-like block: class, function, types,
// regex, template literal, line and single-line block comments.
function unit(i, rng) {
  switch (Math.floor(rng() * 4)) {
    case 0:
      return [
        `export class Store${i}<T> extends Base {`,
        `  private readonly items: Map<string, T> = new Map();`,
        `  /** Returns the item for key ${i}. */`,
        `  get${i}(key: string, fallback = 0x1f): T | undefined {`,
        "    const label = `store ${i}: ${key} (${fallback})`;",
        `    // skip empty keys`,
        `    if (!key || /^\\s*$/.test(key)) return undefined;`,
        `    return this.items.get(key) ?? (label.length > 80 ? undefined : (fallback as unknown as T));`,
        `  }`,
        `}`,
      ];
    case 1:
      return [
        `export function compute${i}(values: number[], scale = 1.5e3): number {`,
        `  let total = 0;`,
        `  for (const v of values) { total += v * scale; } /* accumulate ${i} */`,
        `  return total > ${i} ? total : -1;`,
        `}`,
      ];
    case 2:
      return [
        `export interface Options${i} { name: string; retries?: number; tags: string[] }`,
        `type Alias${i} = Readonly<Options${i}> | null;`,
        `const TABLE${i}: Alias${i}[] = [null, { name: 'x${i}', tags: ["a", "b", 42n] }];`,
      ];
    default:
      return [
        `// pattern ${i}: matches ids like item-42`,
        `const PATTERN${i} = /^item-(\\d+)$/i;`,
        `export const parse${i} = (s: string): string | null => PATTERN${i}.exec(s)?.[1] ?? null;`,
      ];
  }
}

function buildLines() {
  const rng = mulberry32(20260724);
  const lines = [];
  for (let i = 0; lines.length < LINE_COUNT; i++) lines.push(...unit(i, rng));
  lines.length = LINE_COUNT;
  return lines;
}

const LINES_V1 = buildLines();
const MID = Math.floor(LINES_V1.length / 2);
LINES_V1[MID] = "  const middle = 12;";
const LINES_V2 = LINES_V1.slice();
LINES_V2[MID] = "  const middle = 13;";
const SRC_V1 = LINES_V1.join("\n");
const SRC_V2 = LINES_V2.join("\n");

export default (bench) => {
  const lowlight = createLowlightHighlighter();
  const julIncremental = createJulHighlighter();
  let flip = 0;

  const baseline = "highlight-lowlight-full-3000";
  bench(
    baseline,
    async () => {
      const ranges = await lowlight.highlight(SRC_V1, "typescript");
      assert(ranges.length > 0, "lowlight produced no TypeScript highlights");
    },
    LOWLIGHT_BUDGET_MS,
  );

  bench(
    "highlight-jul-full-3000",
    () => {
      const ranges = createJulHighlighter().highlight(SRC_V1, "ts");
      assert(ranges.length > 0, "Jul produced no TypeScript highlights");
    },
    baseline,
  );

  bench(
    "highlight-jul-incremental-edit",
    () => {
      flip ^= 1;
      const ranges = julIncremental.highlight(flip ? SRC_V2 : SRC_V1, "ts", "bench-block");
      assert(ranges.length > 0, "Jul produced no incremental TypeScript highlights");
    },
    INCREMENTAL_BUDGET_MS,
  );
};
