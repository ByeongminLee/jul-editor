import type { HighlightToken } from "@jul-editor/core";
import type { JulThemeRoles } from "./roles.js";

/** Maps each jul highlight token to the syntax role that colors it. `tag` has no token. */
export function syntaxToJulTokens(syntax: JulThemeRoles["syntax"]): Record<HighlightToken, string> {
  return {
    keyword: syntax.keyword,
    string: syntax.string,
    comment: syntax.comment,
    number: syntax.number,
    title: syntax.func,
    function: syntax.func,
    attr: syntax.attribute,
    built_in: syntax.constant,
    type: syntax.type,
    literal: syntax.constant,
    meta: syntax.decorator,
    variable: syntax.variable,
    punctuation: syntax.punctuation,
  };
}
