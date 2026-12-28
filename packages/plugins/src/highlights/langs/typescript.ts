import { createScriptLexer } from "./javascript.js";

export const typescriptLexer = createScriptLexer({ ts: true, jsx: false });
export const tsxLexer = createScriptLexer({ ts: true, jsx: true });
