"use client";

import { useMemo } from "react";
import type { JulTheme, JulThemeRoles } from "./roles.js";
import { themeCss, type ThemeCssOptions } from "./theme-to-css.js";

export interface JulThemeStylesProps extends ThemeCssOptions {
  theme: JulTheme | JulThemeRoles;
}

/** Renders the theme stylesheet in a <style> element. The CSS string is memoized per input. */
export function JulThemeStyles({ theme, scope, mode }: JulThemeStylesProps) {
  const css = useMemo(() => themeCss(theme, { scope, mode }), [theme, scope, mode]);
  return <style data-jul-editor-theme="">{css}</style>;
}
