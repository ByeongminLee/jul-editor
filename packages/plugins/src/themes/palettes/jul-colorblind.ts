import type { JulTheme } from "../roles.js";

// Built for red-green and blue-yellow deficiencies: tokens differ by lightness and by
// a blue-versus-orange hue axis. No pair of roles depends on red versus green.
export const julColorblindPalette: JulTheme = {
  light: {
    bg: { editor: "#fcfcf9", inset: "#f1f2f4", elevated: "#ffffff" },
    fg: { base: "#1b1f27", muted: "#55606e" },
    border: "#cfd4dc",
    accent: { primary: "#1f5fa8", subtle: "#dce8f6" },
    states: { added: "#1b6aa5", removed: "#b35c00", warn: "#8f6a00", info: "#4a5fa0" },
    syntax: {
      comment: "#5d6572",
      string: "#8f4300",
      number: "#6b3f00",
      keyword: "#103a8c",
      func: "#2d6fc0",
      type: "#0c5e78",
      variable: "#1b1f27",
      punctuation: "#3d4451",
      constant: "#9a4a00",
      attribute: "#4b3d9a",
      decorator: "#6b5b95",
      tag: "#0e4d6e",
    },
  },
  dark: {
    bg: { editor: "#1a1d24", inset: "#14161c", elevated: "#252932" },
    fg: { base: "#d9dee8", muted: "#98a1b0" },
    border: "#363c48",
    accent: { primary: "#7fb2ff", subtle: "#223551" },
    states: { added: "#6fb6ff", removed: "#ffb070", warn: "#e6c35c", info: "#9fb3ff" },
    syntax: {
      comment: "#8f98a6",
      string: "#ffb36b",
      number: "#ffd08a",
      keyword: "#7aa8ff",
      func: "#a9d0ff",
      type: "#6fd4e8",
      variable: "#d9dee8",
      punctuation: "#b0b8c6",
      constant: "#ffa25c",
      attribute: "#c3b5ff",
      decorator: "#9ea8ff",
      tag: "#5fa8ff",
    },
  },
};
