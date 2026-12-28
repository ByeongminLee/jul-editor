import type { JulTheme } from "../roles.js";

// High saturation: strong purple and blue accents with bright syntax hues on dark.
export const julVividPalette: JulTheme = {
  light: {
    bg: { editor: "#ffffff", inset: "#f4f1ff", elevated: "#ffffff" },
    fg: { base: "#1a1a2e", muted: "#5a5873" },
    border: "#e0dcf0",
    accent: { primary: "#6b2cf5", subtle: "#ece4ff" },
    states: { added: "#00a152", removed: "#e0245e", warn: "#d97706", info: "#0077d4" },
    syntax: {
      comment: "#66667a",
      string: "#0b7a3e",
      number: "#c2410c",
      keyword: "#8b1fd1",
      func: "#0a58ca",
      type: "#00807a",
      variable: "#1a1a2e",
      punctuation: "#4a4a63",
      constant: "#b8410b",
      attribute: "#7c6100",
      decorator: "#9d174d",
      tag: "#be185d",
    },
  },
  dark: {
    bg: { editor: "#0f1020", inset: "#0a0b18", elevated: "#1a1c33" },
    fg: { base: "#e8e6ff", muted: "#9b98c4" },
    border: "#2c2e52",
    accent: { primary: "#a78bfa", subtle: "#2a2050" },
    states: { added: "#4ade80", removed: "#fb7185", warn: "#fbbf24", info: "#38bdf8" },
    syntax: {
      comment: "#9896c0",
      string: "#6ee7a0",
      number: "#ffa45c",
      keyword: "#d08bff",
      func: "#7cb8ff",
      type: "#5eead4",
      variable: "#e8e6ff",
      punctuation: "#b7b4dd",
      constant: "#ffd166",
      attribute: "#fde047",
      decorator: "#f9a8d4",
      tag: "#fb7fb0",
    },
  },
};
