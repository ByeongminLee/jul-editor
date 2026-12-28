// Palette for the table cell background. Tokens are the same names core stores
// (`backgroundColor` on a tableCell, see model/builtins.ts COLOR_PALETTE), never hex.
// Each token has a light and a dark fill. Text is --jul-text on light, and the
// dark text colour below on dark. The contrast test in table.test.tsx keeps
// every pair at 4.5:1 or more. The demo stylesheet copies these values.

export const CELL_BACKGROUND_TOKENS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
export type CellBackgroundToken = (typeof CELL_BACKGROUND_TOKENS)[number];

/** Text colours the fills are checked against (light theme text, dark theme text). */
export const CELL_TEXT_COLOR = { light: "#1f2328", dark: "#e6edf3" } as const;

export const CELL_BACKGROUND_FILLS: Record<CellBackgroundToken, { light: string; dark: string }> = {
  gray: { light: "#e6e8eb", dark: "#3a3f47" },
  brown: { light: "#eaddd2", dark: "#4a3a2e" },
  orange: { light: "#fde2c4", dark: "#5a3e1f" },
  yellow: { light: "#fff1b8", dark: "#5a4f1c" },
  green: { light: "#d8f2dc", dark: "#2b4a33" },
  blue: { light: "#d6e8fb", dark: "#2a3f5c" },
  purple: { light: "#e6dcf7", dark: "#41325c" },
  pink: { light: "#fbdcea", dark: "#5a2f44" },
  red: { light: "#fbd3cf", dark: "#5c2a27" },
};

export function isCellBackgroundToken(v: unknown): v is CellBackgroundToken {
  return typeof v === "string" && (CELL_BACKGROUND_TOKENS as readonly string[]).includes(v);
}
