/** One complete color set for a single variant (light or dark). Every value is #rrggbb. */
export interface JulThemeRoles {
  bg: { editor: string; inset: string; elevated: string };
  fg: { base: string; muted: string };
  border: string;
  accent: { primary: string; subtle: string };
  states: { added: string; removed: string; warn: string; info: string };
  syntax: {
    comment: string;
    string: string;
    number: string;
    keyword: string;
    func: string;
    type: string;
    variable: string;
    punctuation: string;
    constant: string;
    attribute: string;
    decorator: string;
    tag: string;
  };
}

/** A theme is a light role set and a dark role set. */
export interface JulTheme {
  light: JulThemeRoles;
  dark: JulThemeRoles;
}
