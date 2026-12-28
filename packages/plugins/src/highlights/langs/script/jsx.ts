import { isIdentStart, isSpace } from "../../runtime/char-class.js";
import { emit, push, quotedEnd, replaceTop, scanTagName, type ScriptCtx } from "./context.js";

// JSX is lexed by modes on the same stack: J (open tag attributes), X (children
// text) and K (closing tag). "{" inside a tag or in children returns to code.
// ponytail: a tag or attribute string that spans lines is cut at the line end.
export function lexJsx(ctx: ScriptCtx, mode: "J" | "X" | "K"): void {
  if (mode === "J") lexOpenTag(ctx);
  else if (mode === "X") lexChildren(ctx);
  else lexCloseTag(ctx);
}

function lexOpenTag(ctx: ScriptCtx): void {
  const { line, lineEnd, out } = ctx;
  const start = out.pos;
  const c = line.charAt(start);
  if (isSpace(c) || c === "=") {
    out.pos++;
  } else if (c === ">") {
    replaceTop(ctx, "X");
    out.pos++;
  } else if (c === "/" && line.charAt(start + 1) === ">") {
    ctx.stack.pop();
    out.pos += 2;
    ctx.regexOk = false;
  } else if (c === '"' || c === "'") {
    out.pos = quotedEnd(line, start + 1, lineEnd, c);
    emit(ctx, "string", start, out.pos);
  } else if (c === "{") {
    push(ctx, "R");
    ctx.regexOk = true;
    out.pos++;
  } else if (isIdentStart(c)) {
    out.pos = scanTagName(line, start, lineEnd);
    emit(ctx, "attr", start, out.pos);
  } else {
    out.pos++;
  }
}

function lexChildren(ctx: ScriptCtx): void {
  const { line, lineEnd, out } = ctx;
  let j = out.pos;
  while (j < lineEnd && line.charAt(j) !== "<" && line.charAt(j) !== "{") j++;
  if (j >= lineEnd) {
    out.pos = lineEnd;
    return;
  }
  if (line.charAt(j) === "{") {
    push(ctx, "R");
    ctx.regexOk = true;
    out.pos = j + 1;
    return;
  }
  const next = line.charAt(j + 1);
  if (next === "/") {
    replaceTop(ctx, "K");
    out.pos = j + 2;
  } else if (next === ">") {
    push(ctx, "X");
    out.pos = j + 2;
  } else if (isIdentStart(next)) {
    const end = scanTagName(line, j + 1, lineEnd);
    emit(ctx, "title", j + 1, end);
    push(ctx, "J");
    out.pos = end;
  } else {
    out.pos = j + 1;
  }
}

function lexCloseTag(ctx: ScriptCtx): void {
  const { line, lineEnd, out } = ctx;
  const start = out.pos;
  const c = line.charAt(start);
  if (c === ">") {
    ctx.stack.pop();
    out.pos++;
    ctx.regexOk = false;
  } else if (isIdentStart(c)) {
    out.pos = scanTagName(line, start, lineEnd);
    emit(ctx, "title", start, out.pos);
  } else {
    out.pos++;
  }
}
