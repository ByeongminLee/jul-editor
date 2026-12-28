// One palette source: the CSS values in table.css must equal the TS palette
// (cell-background.ts) for light, dark (theme) and dark (system).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CELL_BACKGROUND_FILLS, CELL_BACKGROUND_TOKENS } from "./cell-background.js";

const css = readFileSync(resolve(__dirname, "table.css"), "utf8");

/** The `--jul-cell-<token>: #hex` declarations of one palette section, by marker comment. */
function section(marker: string): Record<string, string> {
  const start = css.indexOf(`/* palette: ${marker} */`);
  expect(start, `marker ${marker}`).toBeGreaterThan(-1);
  const rest = css.slice(start + 1);
  const next = rest.indexOf("/* palette:");
  const body = next === -1 ? rest : rest.slice(0, next);
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--jul-cell-(\w+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!.toLowerCase();
  return out;
}

describe("table.css palette matches the TypeScript palette", () => {
  it("light values", () => {
    const css_ = section("light");
    for (const t of CELL_BACKGROUND_TOKENS) expect(css_[t], t).toBe(CELL_BACKGROUND_FILLS[t].light);
  });
  it("dark values (theme)", () => {
    const css_ = section("dark");
    for (const t of CELL_BACKGROUND_TOKENS) expect(css_[t], t).toBe(CELL_BACKGROUND_FILLS[t].dark);
  });
  it("dark values (system preference)", () => {
    const css_ = section("dark (system)");
    for (const t of CELL_BACKGROUND_TOKENS) expect(css_[t], t).toBe(CELL_BACKGROUND_FILLS[t].dark);
  });
  it("every palette token has a background rule", () => {
    for (const t of CELL_BACKGROUND_TOKENS) expect(css.includes(`[data-jul-editor-block-bg="${t}"]`), t).toBe(true);
  });
});
