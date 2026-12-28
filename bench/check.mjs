#!/usr/bin/env node
// CLI: node bench/check.mjs [name...]
// Runs registered benches (5 warmups + 20 timed runs), prints a table of
// medians, and exits 1 if any median exceeds its budget. Suites register
// their own budgets (e.g. against packages/core's diff/serde).
// Import approach: tsx, so a bench can
// `import` package source directly (packages/*/src) without requiring a
// prior `pnpm -r build`.

const results = [];
const registry = [];

function bench(name, fn, budgetMs) {
  registry.push({ name, fn, budgetMs });
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function run(name, fn, budgetMs) {
  for (let i = 0; i < 5; i++) await fn();
  const durations = [];
  for (let i = 0; i < 20; i++) {
    const start = performance.now();
    await fn();
    durations.push(performance.now() - start);
  }
  const med = median(durations);
  results.push({ name, medianMs: med, budgetMs, pass: med <= budgetMs });
}

// Suites: every bench/suites/*.mjs default-exports `(bench) => void` and
// registers its benches. tsx is registered first so suites can import
// packages/*/src/*.ts directly.
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
const { register } = await import("tsx/esm/api");
register();
const suitesDir = join(dirname(fileURLToPath(import.meta.url)), "suites");
for (const f of readdirSync(suitesDir).filter((f) => f.endsWith(".mjs")).sort()) {
  const mod = await import(pathToFileURL(join(suitesDir, f)).href);
  mod.default(bench);
}

async function main() {
  const filter = process.argv.slice(2);
  const selected = new Set(filter.length ? filter : registry.map((b) => b.name));
  // A named budget uses that benchmark's median from this same run.
  for (const name of selected) {
    const entry = registry.find((b) => b.name === name);
    if (!entry) throw new Error(`Unknown benchmark: ${name}`);
    if (typeof entry.budgetMs === "string") selected.add(entry.budgetMs);
  }

  for (const { name, fn, budgetMs } of registry) {
    if (!selected.has(name)) continue;
    const budget = typeof budgetMs === "string" ? results.find((r) => r.name === budgetMs)?.medianMs : budgetMs;
    if (budget === undefined) throw new Error(`Register baseline ${budgetMs} before ${name}`);
    await run(name, fn, budget);
  }

  const nameWidth = Math.max(4, ...results.map((r) => r.name.length));
  console.log(`${"name".padEnd(nameWidth)}  median(ms)  budget(ms)  status`);
  let failed = false;
  for (const r of results) {
    if (!r.pass) failed = true;
    console.log(
      `${r.name.padEnd(nameWidth)}  ${r.medianMs.toFixed(2).padStart(10)}  ${r.budgetMs.toFixed(2).padStart(10)}  ${r.pass ? "PASS" : "FAIL"}`,
    );
  }

  if (failed) {
    console.error("bench/check.mjs: at least one median exceeded its budget");
    process.exit(1);
  }
}

main();
