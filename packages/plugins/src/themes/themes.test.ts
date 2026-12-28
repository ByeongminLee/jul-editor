import { describe, expect, it } from "vitest";
import { contrastRatio, relativeLuminance } from "./contrast.js";
import { julThemes } from "./themes.js";

const VARIANTS = ["light", "dark"] as const;
const HEX = /^#[0-9a-f]{6}$/i;
const SYNTAX_KEYS = ["comment", "string", "number", "keyword", "func", "type", "variable", "punctuation", "constant", "attribute", "decorator", "tag"] as const;

/** Every leaf value of a nested role object, with its dotted path. */
function leaves(obj: Record<string, unknown>, prefix = ""): Array<[string, unknown]> {
  return Object.entries(obj).flatMap(([k, v]) =>
    v !== null && typeof v === "object" ? leaves(v as Record<string, unknown>, `${prefix}${k}.`) : [[`${prefix}${k}`, v] as [string, unknown]],
  );
}

describe("julThemes", () => {
  it("has exactly the four theme names", () => {
    expect(Object.keys(julThemes).sort()).toEqual(["jul", "jul-colorblind", "jul-soft", "jul-vivid"]);
  });

  it.each(Object.keys(julThemes))("%s has a light and a dark role set and nothing else", (name) => {
    const theme = julThemes[name as keyof typeof julThemes];
    expect(Object.keys(theme).sort()).toEqual(["dark", "light"]);
  });

  it.each(Object.keys(julThemes))("%s: every color field in every role set is #rrggbb", (name) => {
    const theme = julThemes[name as keyof typeof julThemes];
    for (const variant of VARIANTS) {
      const colors = leaves(theme[variant] as unknown as Record<string, unknown>);
      expect(colors.length).toBeGreaterThan(0);
      for (const [path, value] of colors) {
        expect(value, `${name}.${variant}.${path}`).toMatch(HEX);
      }
    }
  });

  it.each(Object.keys(julThemes))("%s: every syntax color has at least 4.5:1 against bg.editor", (name) => {
    const theme = julThemes[name as keyof typeof julThemes];
    for (const variant of VARIANTS) {
      const roles = theme[variant];
      for (const key of SYNTAX_KEYS) {
        const ratio = contrastRatio(roles.syntax[key], roles.bg.editor);
        expect(ratio, `${name}.${variant}.syntax.${key} on bg.editor`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(Object.keys(julThemes))("%s: light editor background is lighter than dark editor background", (name) => {
    const theme = julThemes[name as keyof typeof julThemes];
    expect(relativeLuminance(theme.light.bg.editor)).toBeGreaterThan(relativeLuminance(theme.dark.bg.editor));
  });
});
