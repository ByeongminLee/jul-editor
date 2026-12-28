// Typed-language shortcut for codeBlock: "```lang" + Space/Enter right after the bare "```"
// conversion sets the block's language instead of inserting the token as code.

import { getProp } from "../../model/canonical.js";
import { consumeCodeBlockLangGrab } from "../input-rules.js";
import type { Keymap } from "../keymap.js";
import { plainText } from "./caret-edges.js";

// "```lang" typed right after the bare "```" conversion (inputRules.ts's
// codeBlockRule -- content:'code' blocks never run input rules themselves, by
// design) sets the language on the SPACE/Enter that follows, iff the block is
// still exactly a bare lang-token (nothing else typed, language still unset)
// -- keydown/keymap dispatch runs regardless of content kind, unlike input
// rules, so this is the one place that can catch it.
const LANG_TOKEN = /^[a-zA-Z0-9_+-]+$/;

// Only a token that actually names a language may be swallowed as one --
// otherwise the first word of real code ("const x = 1", "ab" + Enter) would
// silently vanish into `props.language`. The common highlight.js grammar
// names plus their usual aliases (the same vocabulary GitHub/Notion accept
// after a fence), lowercase; the comparison lowercases the typed token.
const KNOWN_CODE_LANGUAGES = new Set([
  "plaintext", "text", "txt", "plain",
  "ts", "typescript", "tsx", "mts", "cts", "js", "javascript", "jsx", "mjs", "cjs",
  "json", "jsonc", "json5", "yaml", "yml", "toml", "ini", "xml", "html", "xhtml", "svg", "css", "scss", "sass", "less",
  "markdown", "md", "mdx", "diff", "patch",
  "bash", "sh", "zsh", "shell", "console", "shellsession", "powershell", "ps1", "bat", "cmd", "dockerfile", "docker", "makefile", "make", "nginx",
  "python", "py", "ruby", "rb", "php", "perl", "pl", "lua", "r", "julia", "go", "golang", "rust", "rs",
  "java", "kotlin", "kt", "kts", "scala", "groovy", "gradle", "swift", "objectivec", "objc", "dart",
  "c", "h", "cpp", "c++", "cc", "cxx", "hpp", "csharp", "cs", "fsharp", "fs", "vb", "vbnet",
  "sql", "mysql", "pgsql", "postgres", "postgresql", "graphql", "gql", "prisma", "proto", "protobuf",
  "haskell", "hs", "elixir", "ex", "exs", "erlang", "erl", "clojure", "clj", "ocaml", "ml", "elm", "zig", "nim", "solidity", "sol",
  "vue", "svelte", "astro", "latex", "tex", "wasm", "asm", "x86asm", "mermaid", "http", "csv",
]);

function isKnownCodeLanguage(token: string): boolean {
  return KNOWN_CODE_LANGUAGES.has(token.toLowerCase());
}

export function trySetLanguageFromTyped(ctx: Parameters<Keymap[string]>[0]): boolean {
  const sel = ctx.state.selection;
  if (!sel || sel.type !== "text" || sel.anchor.blockId !== sel.focus.blockId || sel.anchor.offset !== sel.focus.offset) return false;
  const blockId = sel.anchor.blockId;
  // only the Space/Enter immediately following a REAL "```" conversion
  // (inputRules.ts's codeBlockRule) may fire this -- a codeBlock loaded from
  // JSON, pasted, or created via a slash command/setBlockType must never have
  // its first word/line silently swallowed as a language. One-shot: this
  // check itself closes the window, matched or not.
  if (!consumeCodeBlockLangGrab(blockId)) return false;
  const rec = ctx.state.store.records.get(blockId);
  if (!rec) return false;
  const currentLang = getProp<string>({ id: rec.id, type: rec.type, props: rec.props }, "language", ctx.registry) ?? "";
  if (currentLang !== "") return false; // already has a language -- a plain space/newline inside real code
  const text = plainText(rec.content);
  if (sel.anchor.offset !== text.length || !LANG_TOKEN.test(text) || !isKnownCodeLanguage(text)) return false;
  const caret = { blockId, offset: 0 };
  ctx.dispatch((tx) => tx.setProps(blockId, { language: text.toLowerCase() }).replaceContent(blockId, 0, text.length, []).setSelection({ type: "text", anchor: caret, focus: caret }));
  return true;
}
