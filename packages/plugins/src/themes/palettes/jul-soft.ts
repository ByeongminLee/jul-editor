import type { JulTheme } from "../roles.js";

// Low saturation: muted greys with slight hue tints, for long reading sessions.
export const julSoftPalette: JulTheme = {
  light: {
    bg: { editor: "#f8f7f4", inset: "#efeee9", elevated: "#fffffe" },
    fg: { base: "#2c3038", muted: "#6a707b" },
    border: "#dedbd3",
    accent: { primary: "#4f6a8f", subtle: "#e6ebf2" },
    states: { added: "#4d7d5e", removed: "#9a5550", warn: "#8a6d3b", info: "#4f7088" },
    syntax: {
      comment: "#646b76",
      string: "#4e6e52",
      number: "#8a6040",
      keyword: "#6b5a8c",
      func: "#3f6185",
      type: "#3e7274",
      variable: "#33373f",
      punctuation: "#555b66",
      constant: "#8c5a4e",
      attribute: "#7a6a3c",
      decorator: "#7c5d7a",
      tag: "#8a4f63",
    },
  },
  dark: {
    bg: { editor: "#23262c", inset: "#1c1e23", elevated: "#2c3037" },
    fg: { base: "#d0d4da", muted: "#939aa6" },
    border: "#3a3f48",
    accent: { primary: "#9db4d6", subtle: "#2d3a4d" },
    states: { added: "#9bc4a3", removed: "#d99a93", warn: "#d8c28f", info: "#9ab8cc" },
    syntax: {
      comment: "#8d949f",
      string: "#b5cfa6",
      number: "#d6b08f",
      keyword: "#bfb0d9",
      func: "#a7bfd9",
      type: "#9fcbc7",
      variable: "#d0d4da",
      punctuation: "#a8afbb",
      constant: "#d7a497",
      attribute: "#d9cb97",
      decorator: "#c8a9c4",
      tag: "#d69aae",
    },
  },
};
