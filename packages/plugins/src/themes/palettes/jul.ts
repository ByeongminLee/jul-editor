import type { JulTheme } from "../roles.js";

// Balanced default: warm paper background, mid saturation accents.
export const julPalette: JulTheme = {
  light: {
    bg: { editor: "#fbfaf7", inset: "#f2f0ea", elevated: "#ffffff" },
    fg: { base: "#1d2129", muted: "#5b6270" },
    border: "#d8d4c9",
    accent: { primary: "#2457c5", subtle: "#e3ebfb" },
    states: { added: "#1f7a3a", removed: "#b3261e", warn: "#8a5a00", info: "#0b62a8" },
    syntax: {
      comment: "#5c6370",
      string: "#2d6a2e",
      number: "#9c4a00",
      keyword: "#7c2d9b",
      func: "#1d5fb8",
      type: "#0b6b6b",
      variable: "#2a2f38",
      punctuation: "#4b5260",
      constant: "#a3371c",
      attribute: "#7a5c00",
      decorator: "#8a3f6b",
      tag: "#b0205a",
    },
  },
  dark: {
    bg: { editor: "#1c1f26", inset: "#16181e", elevated: "#262a33" },
    fg: { base: "#d6dae2", muted: "#8e96a5" },
    border: "#343945",
    accent: { primary: "#82aaff", subtle: "#243452" },
    states: { added: "#6fcf7f", removed: "#ff8a80", warn: "#f0c25a", info: "#7cc4ff" },
    syntax: {
      comment: "#8b94a3",
      string: "#a8d98b",
      number: "#f5a86b",
      keyword: "#c99bf0",
      func: "#86b4ff",
      type: "#6fd8d2",
      variable: "#d6dae2",
      punctuation: "#aeb6c4",
      constant: "#ff9f8a",
      attribute: "#eedb88",
      decorator: "#e6a3ff",
      tag: "#f58fb0",
    },
  },
};
