import { julColorblindPalette } from "./palettes/jul-colorblind.js";
import { julPalette } from "./palettes/jul.js";
import { julSoftPalette } from "./palettes/jul-soft.js";
import { julVividPalette } from "./palettes/jul-vivid.js";
import type { JulTheme } from "./roles.js";

export const julThemes = {
  jul: julPalette,
  "jul-soft": julSoftPalette,
  "jul-vivid": julVividPalette,
  "jul-colorblind": julColorblindPalette,
} satisfies Record<string, JulTheme>;

export type JulThemeName = keyof typeof julThemes;
