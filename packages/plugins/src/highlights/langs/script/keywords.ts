// Word sets for the JavaScript and TypeScript lexers. Built once at load time.
const words = (list: string): Set<string> => new Set(list.split(/\s+/));

export const JS_KEYWORDS = words(
  "async await break case catch class const continue debugger default delete do else export extends " +
    "finally for function if import in instanceof let new return static super switch this throw try " +
    "typeof var void while with yield",
);

export const TS_KEYWORDS = words(
  "abstract as declare enum implements infer interface keyof namespace private protected public readonly satisfies type",
);

export const TS_TYPE_NAMES = words("string number boolean any unknown never void bigint symbol object");

// A type name right after one of these is a type, e.g. `let x: number` or `Array<string>`.
export const TYPE_PREFIX = words(": < | & as =>");

export const LITERALS = words("true false null undefined NaN Infinity");

export const BUILT_INS = words(
  "console Math JSON Promise Object Array Map Set WeakMap Date Error RegExp Symbol Reflect Proxy window document",
);

// The word after one of these is a declared name, e.g. `class Foo`.
export const DECL_WORDS = words("class interface enum type namespace");

// After one of these words a "/" starts a regex, not a division.
export const REGEX_AFTER = words("return typeof instanceof in delete void throw case do else yield await");
