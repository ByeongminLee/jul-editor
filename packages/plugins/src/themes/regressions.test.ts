import { describe, expect, it } from "vitest";
import { relativeLuminance } from "./contrast.js";
import { julPalette } from "./palettes/jul.js";
import { themeCss } from "./theme-to-css.js";
import type { JulTheme } from "./roles.js";

const cloneTheme = (): JulTheme => structuredClone(julPalette);

describe("themeCss: scope validation", () => {
  // Regression C1: a scope with declaration, block or comment syntax would inject CSS.
  it.each(["{", ";", "@", "/*", "\n"])("rejects a scope containing %j with TypeError", (bad) => {
    expect(() => themeCss(julPalette, { scope: `:root${bad}` })).toThrow(TypeError);
  });

  it("rejects the injection payload from a scope with a rule", () => {
    expect(() => themeCss(julPalette, { scope: ":root, body { display: none }" })).toThrow(TypeError);
  });

  it.each([":root", ".my-editor", "[data-theme=dark] .x", "#app > .ed"])("accepts the normal selector %s", (scope) => {
    expect(() => themeCss(julPalette, { scope })).not.toThrow();
    expect(themeCss(julPalette, { scope })).toContain(`${scope} {`);
  });
});

describe("themeCss: color validation", () => {
  // Regression C2: every color written to CSS must be #rrggbb or #rgb.
  it("rejects a role value that is not a hex color", () => {
    const theme = cloneTheme();
    theme.light.bg.editor = "red";
    expect(() => themeCss(theme, { mode: "light" })).toThrow(TypeError);
  });

  it("rejects a role value that carries a CSS injection payload", () => {
    const theme = cloneTheme();
    theme.light.bg.editor = "#ffffff}body{background:url(https://evil.example/x.png)}:root{--x:";
    expect(() => themeCss(theme, { mode: "light" })).toThrow(TypeError);
  });

  it("names the role path in the TypeError", () => {
    const theme = cloneTheme();
    theme.light.bg.editor = "not-a-color";
    expect(() => themeCss(theme, { mode: "light" })).toThrow(/bg\.editor/);
  });

  it("accepts a 3-digit hex and emits it expanded to 6 digits", () => {
    const theme = cloneTheme();
    theme.light.bg.editor = "#fff";
    const css = themeCss(theme, { mode: "light" });
    expect(css).toContain("--jul-editor-code-bg: #ffffff;");
    expect(css).not.toContain("#fff;");
  });
});

describe("relativeLuminance: short hex and invalid input", () => {
  // Regression C3: #rgb must expand to #rrggbb, not be parsed as a wrong 6-digit value.
  it("treats #fff as white", () => {
    expect(relativeLuminance("#fff")).toBeCloseTo(1, 6);
  });

  it.each(["nope", "#12345", "#zzzzzz"])("throws TypeError for invalid color %j", (bad) => {
    expect(() => relativeLuminance(bad)).toThrow(TypeError);
  });
});
