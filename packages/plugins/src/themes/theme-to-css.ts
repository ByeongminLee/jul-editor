import { HIGHLIGHT_TOKENS } from "@jul-editor/core";
import { expandHex, relativeLuminance } from "./contrast.js";
import { syntaxToJulTokens } from "./map-tokens.js";
import type { JulTheme, JulThemeRoles } from "./roles.js";

export interface ThemeCssOptions {
  /** Selector for the variable block. Default ":root". */
  scope?: string;
  /** "system" emits light-dark() pairs; "light" or "dark" emit one variant. Default "system". */
  mode?: "system" | "light" | "dark";
}

type Mode = "system" | "light" | "dark";

/** Copies a theme (or one role set) with every color expanded to #rrggbb. Every leaf is a color,
 * so a bad one throws a TypeError naming its path, e.g. "light.bg.editor" or "bg.editor". */
function expandColors<T>(node: T, path: string): T {
  if (typeof node === "string") return expandHex(node, path || "color") as T;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    out[key] = expandColors(value, path ? `${path}.${key}` : key);
  }
  return out as T;
}

/** A #rrggbb color mixed into transparent, for tinted diff backgrounds. */
const tint = (hex: string, percent: number): string => `color-mix(in srgb, ${hex} ${percent}%, transparent)`;

/** A state color mixed with the text color, so it stays readable on its own diff tints. */
const textOn = (hex: string, r: JulThemeRoles): string => `color-mix(in srgb, ${hex} 50%, ${r.fg.base})`;

// CSS variables read by jul's plugins, each with the role its value comes from.
const VARIABLES: Array<[string, (r: JulThemeRoles) => string]> = [
  ["--jul-editor-code-bg", (r) => r.bg.editor],
  ["--jul-editor-code-fg", (r) => r.fg.base],
  ["--jul-editor-code-muted", (r) => r.fg.muted],
  ["--jul-editor-code-border", (r) => r.border],
  ["--jul-editor-code-accent", (r) => r.accent.primary],
  ["--jul-editor-code-added", (r) => r.states.added],
  ["--jul-editor-code-removed", (r) => r.states.removed],
  ["--jul-editor-code-sidebar", (r) => r.bg.inset],
  ["--jul-editor-code-panel", (r) => r.bg.elevated],
  ["--jul-editor-diff-surface", (r) => r.bg.elevated],
  ["--jul-editor-diff-text", (r) => r.fg.base],
  ["--jul-editor-diff-muted", (r) => r.fg.muted],
  ["--jul-editor-diff-border", (r) => r.border],
  ["--jul-editor-diff-author", (r) => r.accent.primary],
  ["--jul-editor-diff-ins-line", (r) => r.states.added],
  ["--jul-editor-diff-ins-bg", (r) => tint(r.states.added, 16)],
  ["--jul-editor-diff-insert-bg", (r) => tint(r.states.added, 16)],
  ["--jul-editor-diff-insert-fg", (r) => textOn(r.states.added, r)],
  ["--jul-editor-diff-insert-mark", (r) => tint(r.states.added, 20)],
  ["--jul-editor-diff-del-line", (r) => r.states.removed],
  ["--jul-editor-diff-del-bg", (r) => tint(r.states.removed, 14)],
  ["--jul-editor-diff-delete-bg", (r) => tint(r.states.removed, 14)],
  ["--jul-editor-diff-delete-fg", (r) => textOn(r.states.removed, r)],
  ["--jul-editor-diff-delete-mark", (r) => tint(r.states.removed, 20)],
  ["--jul-editor-diff-modify", (r) => r.states.warn],
  ["--jul-editor-diff-move", (r) => r.states.info],
  ["--jul-editor-diff-format", (r) => r.states.info],
  ["--jul-editor-diff-fmt-bg", (r) => tint(r.states.info, 18)],
];

/** Builds the stylesheet for a theme: the code/diff variables, plus one ::highlight rule per token.
 * A light/dark pair uses light-dark() in system mode. A single role set gets plain colors,
 * in the variant that its editor background belongs to. */
export function themeCss(input: JulTheme | JulThemeRoles, opts: ThemeCssOptions = {}): string {
  const scope = opts.scope ?? ":root";
  // a scope is written raw into the stylesheet, so it must be a plain selector: no block, declaration, at-rule or comment syntax
  if (/[{};@\r\n]|\/\*|\*\//.test(scope)) {
    throw new TypeError(`themeCss: scope ${JSON.stringify(scope)} must be a plain selector (no { } ; @, comments or newlines)`);
  }
  const theme = expandColors(input, "");
  const isPair = "light" in theme && "dark" in theme;
  const pair: JulTheme = isPair ? theme : { light: theme, dark: theme };
  const mode: Mode = isPair ? (opts.mode ?? "system") : relativeLuminance(theme.bg.editor) < 0.5 ? "dark" : "light";

  const value = (light: string, dark: string): string => {
    if (mode === "system") return `light-dark(${light}, ${dark})`;
    return mode === "light" ? light : dark;
  };
  const pickRole = (read: (r: JulThemeRoles) => string): string => value(read(pair.light), read(pair.dark));
  const lightTokens = syntaxToJulTokens(pair.light.syntax);
  const darkTokens = syntaxToJulTokens(pair.dark.syntax);

  const declarations = [
    `  color-scheme: ${mode === "system" ? "light dark" : mode};`,
    ...VARIABLES.map(([name, read]) => `  ${name}: ${pickRole(read)};`),
    ...HIGHLIGHT_TOKENS.map((token) => `  --jul-editor-code-token-${token}: ${value(lightTokens[token], darkTokens[token])};`),
  ];
  const highlightScope = scope === ":root" ? "" : `:is(:is(${scope}), :is(${scope}) *)`;
  const rules = HIGHLIGHT_TOKENS.map((token) => `${highlightScope}::highlight(jul-editor-${token}) {\n  color: ${value(lightTokens[token], darkTokens[token])};\n}`);

  return `${scope} {\n${declarations.join("\n")}\n}\n\n${rules.join("\n\n")}\n`;
}
