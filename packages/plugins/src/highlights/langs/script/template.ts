import { emit, push, type ScriptCtx } from "./context.js";

// Lexes template text from `from` up to the closing backtick or the next "${".
// The text from `segStart` becomes one string token. The caller has already
// pushed "T" when the template is open.
export function runTemplate(ctx: ScriptCtx, segStart: number, from: number): void {
  const { line, lineEnd, out } = ctx;
  let j = from;
  while (j < lineEnd) {
    const c = line.charAt(j);
    if (c === "\\") {
      j += 2;
      continue;
    }
    if (c === "`") {
      j++;
      emit(ctx, "string", segStart, j);
      ctx.stack.pop();
      ctx.regexOk = false;
      out.pos = j;
      return;
    }
    if (c === "$" && line.charAt(j + 1) === "{" && push(ctx, "E")) {
      j += 2;
      emit(ctx, "string", segStart, j);
      ctx.regexOk = true;
      out.pos = j;
      return;
    }
    j++;
  }
  emit(ctx, "string", segStart, lineEnd);
  out.pos = lineEnd;
}
