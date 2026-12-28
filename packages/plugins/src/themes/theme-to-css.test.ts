import { HIGHLIGHT_TOKENS } from "@jul-editor/core";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast.js";
import { themeCss } from "./theme-to-css.js";
import { julThemes } from "./themes.js";

const jul = julThemes.jul;
const count = (css: string, re: RegExp): number => (css.match(re) ?? []).length;

// Token -> syntax role, as specified for syntaxToJulTokens.
const TOKEN_ROLE = {
  keyword: "keyword",
  string: "string",
  comment: "comment",
  number: "number",
  title: "func",
  function: "func",
  attr: "attribute",
  built_in: "constant",
  type: "type",
  literal: "constant",
  meta: "decorator",
  variable: "variable",
  punctuation: "punctuation",
} as const;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("themeCss: system mode (default)", () => {
  const css = themeCss(jul);

  it("emits one ::highlight rule per token (13 total)", () => {
    expect(HIGHLIGHT_TOKENS).toHaveLength(13);
    expect(count(css, /::highlight\(jul-editor-[a-z_]+\)/g)).toBe(13);
    for (const token of HIGHLIGHT_TOKENS) {
      expect(css).toMatch(new RegExp(`::highlight\\(jul-editor-${token}\\)\\s*\\{`));
    }
  });

  it.each(HIGHLIGHT_TOKENS)("%s rule uses light-dark() with the light and dark syntax colors", (token) => {
    const role = TOKEN_ROLE[token];
    const light = jul.light.syntax[role];
    const dark = jul.dark.syntax[role];
    const re = new RegExp(`::highlight\\(jul-editor-${token}\\)\\s*\\{[^}]*light-dark\\(\\s*${escapeRe(light)}\\s*,\\s*${escapeRe(dark)}\\s*\\)`, "i");
    expect(css).toMatch(re);
  });

  it("declares color-scheme: light dark", () => {
    expect(css).toContain("color-scheme: light dark");
  });

  it("declares --jul-editor-code-bg and --jul-editor-code-fg exactly once each", () => {
    expect(count(css, /--jul-editor-code-bg\s*:/g)).toBe(1);
    expect(count(css, /--jul-editor-code-fg\s*:/g)).toBe(1);
  });

  it("puts the variable block on :root by default", () => {
    expect(css).toMatch(/:root\s*\{[^}]*--jul-editor-code-bg\s*:/);
  });
});

describe("themeCss: mode light", () => {
  const css = themeCss(jul, { mode: "light" });

  it("contains no light-dark() and declares color-scheme: light", () => {
    expect(css).not.toContain("light-dark(");
    expect(css).toMatch(/color-scheme:\s*light\s*[;}]/);
    expect(css).not.toContain("color-scheme: light dark");
  });

  it("uses the light syntax colors for every token", () => {
    for (const token of HIGHLIGHT_TOKENS) {
      const role = TOKEN_ROLE[token];
      expect(css, `${token} light color`).toMatch(new RegExp(`::highlight\\(jul-editor-${token}\\)\\s*\\{[^}]*${escapeRe(jul.light.syntax[role])}`, "i"));
    }
  });

  it("still emits 13 highlight rules and one code-bg declaration", () => {
    expect(count(css, /::highlight\(jul-editor-[a-z_]+\)/g)).toBe(13);
    expect(count(css, /--jul-editor-code-bg\s*:/g)).toBe(1);
  });
});

describe("themeCss: mode dark", () => {
  const css = themeCss(jul, { mode: "dark" });

  it("contains no light-dark() and declares color-scheme: dark", () => {
    expect(css).not.toContain("light-dark(");
    expect(css).toMatch(/color-scheme:\s*dark\s*[;}]/);
    expect(css).not.toContain("color-scheme: light dark");
  });

  it("uses the dark syntax colors for every token", () => {
    for (const token of HIGHLIGHT_TOKENS) {
      const role = TOKEN_ROLE[token];
      expect(css, `${token} dark color`).toMatch(new RegExp(`::highlight\\(jul-editor-${token}\\)\\s*\\{[^}]*${escapeRe(jul.dark.syntax[role])}`, "i"));
    }
  });
});

describe("themeCss: scope", () => {
  it("uses the custom scope as the selector of the variable block", () => {
    const css = themeCss(jul, { scope: ".my-editor" });
    expect(css).toMatch(/\.my-editor\s*\{[^}]*--jul-editor-code-bg\s*:/);
    expect(css).toContain(":is(:is(.my-editor), :is(.my-editor) *)::highlight(jul-editor-keyword)");
    expect(css).not.toMatch(/:root\s*\{[^}]*--jul-editor-code-bg/);
  });
});

describe("themeCss: single role set", () => {
  it("given one JulThemeRoles (not a light/dark pair) emits plain colors, no light-dark()", () => {
    const css = themeCss(jul.dark);
    expect(css).not.toContain("light-dark(");
    for (const token of HIGHLIGHT_TOKENS) {
      const role = TOKEN_ROLE[token];
      expect(css, `${token} dark color`).toMatch(new RegExp(`::highlight\\(jul-editor-${token}\\)\\s*\\{[^}]*${escapeRe(jul.dark.syntax[role])}`, "i"));
    }
  });
});

describe("themeCss: diff text contrast", () => {
  const cases = Object.entries(julThemes).flatMap(([name, theme]) => (["light", "dark"] as const).map((mode) => ({ name, mode, theme })));
  const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

  // Resolves "#rrggbb" or "color-mix(in srgb, #rrggbb N%, <#rrggbb or transparent>)" as painted over `under`.
  const paint = (value: string, under: string): string => {
    const mix = /^color-mix\(in srgb, (#\w{6}) (\d+)%, (#\w{6}|transparent)\)$/.exec(value);
    if (!mix) return value;
    const [, color, percent, rest] = mix as unknown as [string, string, string, string];
    const other = rgb(rest === "transparent" ? under : rest);
    const share = Number(percent) / 100;
    return `#${rgb(color).map((c, i) => Math.round(c * share + other[i]! * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
  };

  it.each(cases)("$name $mode: deleted and inserted text reach 4.5:1", ({ theme, mode }) => {
    const css = themeCss(theme, { mode });
    const read = (name: string): string => new RegExp(`--jul-editor-diff-${name}: ([^;]+);`).exec(css)![1]!;
    const { bg, fg } = theme[mode];
    for (const surface of [bg.editor, bg.inset, bg.elevated]) {
      for (const [kind, text] of [["delete", read("delete-fg")], ["insert", read("insert-fg")], ["insert", fg.base]] as const) {
        for (const under of [surface, paint(read(`${kind}-bg`), surface), paint(read(`${kind}-mark`), surface)]) {
          expect(contrastRatio(paint(text, under), under), `${kind} ${text} on ${under}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
