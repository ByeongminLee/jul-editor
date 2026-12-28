// Trust boundary for wire ops. Anything that arrives over a transport is
// untrusted: a hosted authority (or a leader tab) must refuse a batch before
// it touches the store. validateWireOps never throws. It first copies the
// input into plain JSON (so getters run once and nothing is shared with the
// caller), then checks every op kind that can carry a block, mark, inline or
// attribute, including nested children and table cells.

import { sanitizeImageSource, sanitizeUrl } from "@jul-editor/core";
import type { Registry } from "@jul-editor/core";
import type { WireOp } from "./types.js";

export interface WireLimits {
  /** Ops in one batch. */
  maxOps: number;
  /** Blocks in one batch, nested children included. */
  maxBlocks: number;
  /** Block nesting depth (JSON values may nest about twice as deep). */
  maxDepth: number;
  /** Inline nodes in one batch. */
  maxInlines: number;
  /** Characters in any single string (text, ids, attribute values). */
  maxStringLength: number;
}

export const DEFAULT_WIRE_LIMITS: WireLimits = { maxOps: 500, maxBlocks: 2000, maxDepth: 32, maxInlines: 10000, maxStringLength: 200_000 };

export type WireErrorCode =
  | "malformed"
  | "unknown-block"
  | "unknown-mark"
  | "unknown-inline"
  | "unsafe-url"
  | "too-many-ops"
  | "too-many-blocks"
  | "too-deep"
  | "too-large";

export interface WireError {
  code: WireErrorCode;
  /** Where in the batch the problem is, e.g. `ops[2].block.children[0].type`. */
  path: string;
  message: string;
}

export type WireValidation = { ok: true; ops: WireOp[] } | { ok: false; error: WireError };

export interface ValidateWireOptions {
  registry: Registry;
  limits?: Partial<WireLimits>;
}

type Rec = Record<string, unknown>;
interface Ctx {
  /** Block ids seen in the current op's payload: one id twice would put a block in two places. */
  ids: Set<string>;
  registry: Registry;
  limits: WireLimits;
  blocks: number;
  inlines: number;
}

class Refusal {
  constructor(readonly error: WireError) {}
}

function refuse(code: WireErrorCode, path: string, message: string): never {
  throw new Refusal({ code, path, message });
}

export function validateWireOps(ops: unknown, options: ValidateWireOptions): WireValidation {
  const limits: WireLimits = { ...DEFAULT_WIRE_LIMITS, ...options.limits };
  const ctx: Ctx = { ids: new Set(), registry: options.registry, limits, blocks: 0, inlines: 0 };
  try {
    if (!Array.isArray(ops)) refuse("malformed", "ops", "ops must be an array");
    if (ops.length > limits.maxOps) refuse("too-many-ops", "ops", `${ops.length} ops exceed the limit of ${limits.maxOps}`);
    const plain = copyPlain(ops, 0, "ops", limits) as unknown[];
    plain.forEach((op, i) => checkOp(op, `ops[${i}]`, ctx));
    return { ok: true, ops: plain as WireOp[] };
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, error: e.error };
    return { ok: false, error: { code: "malformed", path: "ops", message: "input could not be read as JSON" } };
  }
}

/** Deep copy into fresh plain JSON. Refuses functions, symbols, bigints,
 * non-finite numbers, holes in arrays, and anything nested past the limit
 * (which also stops cycles). `__proto__` keys are copied as data, not as a prototype. */
function copyPlain(value: unknown, depth: number, path: string, limits: WireLimits): unknown {
  if (depth > limits.maxDepth * 2 + 10) refuse("too-deep", path, "value is nested too deeply");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value.length > limits.maxStringLength) refuse("too-large", path, `string longer than ${limits.maxStringLength}`);
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) refuse("malformed", path, "numbers must be finite");
    return value;
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (let i = 0; i < value.length; i++) {
      if (!(i in value)) refuse("malformed", `${path}[${i}]`, "array holes are not allowed");
      out.push(copyPlain(value[i], depth + 1, `${path}[${i}]`, limits));
    }
    return out;
  }
  if (typeof value === "object") {
    const out: Rec = {};
    for (const key of Object.keys(value)) {
      const v = (value as Rec)[key];
      if (v === undefined) continue; // JSON drops undefined; `unset` carries removals
      Object.defineProperty(out, key, { value: copyPlain(v, depth + 1, `${path}.${key}`, limits), enumerable: true, writable: true, configurable: true });
    }
    return out;
  }
  return refuse("malformed", path, `unsupported value of type ${typeof value}`);
}

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

function rec(v: unknown, path: string): Rec {
  if (!isRec(v)) refuse("malformed", path, "expected an object");
  return v;
}

function list(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) refuse("malformed", path, "expected an array");
  return v;
}

function str(v: unknown, path: string): string {
  if (typeof v !== "string" || v === "") refuse("malformed", path, "expected a non-empty string");
  return v;
}

function nullableStr(v: unknown, path: string): void {
  if (v !== null) str(v, path);
}

function index(v: unknown, path: string): void {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) refuse("malformed", path, "expected a non-negative integer");
}

/** Dangerous URLs: `src` must be a safe image source, `url`/`href` a safe link. Recurses into nested JSON. */
function checkUrls(value: unknown, path: string): void {
  if (Array.isArray(value)) return value.forEach((v, i) => checkUrls(v, `${path}[${i}]`));
  if (isRec(value)) {
    for (const [key, v] of Object.entries(value)) {
      const p = `${path}.${key}`;
      if (typeof v === "string") {
        if (key === "src" && sanitizeImageSource(v) === null) refuse("unsafe-url", p, "image source uses a disallowed scheme");
        if ((key === "url" || key === "href") && sanitizeUrl(v, "link") === null) refuse("unsafe-url", p, "link uses a disallowed scheme");
      } else checkUrls(v, p);
    }
  }
}

function checkOp(raw: unknown, path: string, ctx: Ctx): void {
  const op = rec(raw, path);
  ctx.ids.clear();
  switch (op.type) {
    case "insertBlock":
      nullableStr(op.parentId, `${path}.parentId`);
      nullableStr(op.after, `${path}.after`);
      nullableStr(op.before, `${path}.before`);
      return checkBlock(op.block, `${path}.block`, 1, ctx);
    case "moveBlock":
      str(op.id, `${path}.id`);
      nullableStr(op.newParentId, `${path}.newParentId`);
      nullableStr(op.after, `${path}.after`);
      nullableStr(op.before, `${path}.before`);
      return;
    case "setProps":
      str(op.id, `${path}.id`);
      checkUrls(rec(op.patch, `${path}.patch`), `${path}.patch`);
      if (op.unset !== undefined) list(op.unset, `${path}.unset`).forEach((k, i) => str(k, `${path}.unset[${i}]`));
      return;
    case "setType":
      str(op.id, `${path}.id`);
      if (!ctx.registry.isKnown(str(op.blockType, `${path}.blockType`))) refuse("unknown-block", `${path}.blockType`, `unknown block type "${op.blockType}"`);
      if (op.props !== undefined) checkUrls(rec(op.props, `${path}.props`), `${path}.props`);
      return;
    case "replaceContent":
      str(op.id, `${path}.id`);
      index(op.from, `${path}.from`);
      index(op.to, `${path}.to`);
      if ((op.from as number) > (op.to as number)) refuse("malformed", path, "from must not exceed to");
      return checkInlines(list(op.inlines, `${path}.inlines`), `${path}.inlines`, ctx);
    case "replaceBlock":
      str(op.id, `${path}.id`);
      checkBlock(op.block, `${path}.block`, 1, ctx);
      // the payload's root takes op.id, so no nested block may carry it
      if (ctx.ids.has(op.id as string) && (op.block as Rec).id !== op.id) refuse("malformed", `${path}.block`, `duplicate block id "${op.id}"`);
      return;
    case "removeBlock":
      return void str(op.id, `${path}.id`);
    case "setMark": {
      str(op.id, `${path}.id`);
      index(op.from, `${path}.from`);
      index(op.to, `${path}.to`);
      if ((op.from as number) >= (op.to as number)) refuse("malformed", path, "from must be less than to");
      if (typeof op.add !== "boolean") refuse("malformed", `${path}.add`, "expected true or false");
      const mark = rec(op.mark, `${path}.mark`);
      const mt = str(mark.type, `${path}.mark.type`);
      if (!ctx.registry.isKnownMark(mt)) refuse("unknown-mark", `${path}.mark.type`, `unknown mark type "${mt}"`);
      if (mark.attrs !== undefined) checkUrls(rec(mark.attrs, `${path}.mark.attrs`), `${path}.mark.attrs`);
      return;
    }
    default:
      refuse("malformed", `${path}.type`, `unknown op type ${JSON.stringify(op.type)}`);
  }
}

function checkBlock(raw: unknown, path: string, depth: number, ctx: Ctx): void {
  if (depth > ctx.limits.maxDepth) refuse("too-deep", path, `blocks nest deeper than ${ctx.limits.maxDepth}`);
  if (++ctx.blocks > ctx.limits.maxBlocks) refuse("too-many-blocks", path, `more than ${ctx.limits.maxBlocks} blocks in one batch`);
  const b = rec(raw, path);
  const id = str(b.id, `${path}.id`);
  if (ctx.ids.has(id)) refuse("malformed", `${path}.id`, `duplicate block id "${id}"`);
  ctx.ids.add(id);
  const type = str(b.type, `${path}.type`);
  const spec = ctx.registry.blocks.get(type);
  if (!spec) refuse("unknown-block", `${path}.type`, `unknown block type "${type}"`);
  checkUrls(rec(b.props, `${path}.props`), `${path}.props`);
  if (b.content !== undefined) {
    if (spec.content === "none") refuse("malformed", `${path}.content`, `block type "${type}" takes no content`);
    checkInlines(list(b.content, `${path}.content`), `${path}.content`, ctx);
  }
  if (b.children !== undefined) {
    const kids = list(b.children, `${path}.children`);
    if (kids.length && spec.children === "none") refuse("malformed", `${path}.children`, `block type "${type}" takes no children`);
    kids.forEach((kid, i) => {
      const p = `${path}.children[${i}]`;
      if (Array.isArray(spec.children) && !spec.children.includes(rec(kid, p).type as string)) refuse("malformed", p, `"${type}" does not allow this child`);
      checkBlock(kid, p, depth + 1, ctx);
    });
  }
}

function checkInlines(inlines: unknown[], path: string, ctx: Ctx): void {
  ctx.inlines += inlines.length;
  if (ctx.inlines > ctx.limits.maxInlines) refuse("too-large", path, `more than ${ctx.limits.maxInlines} inline nodes in one batch`);
  inlines.forEach((raw, i) => {
    const p = `${path}[${i}]`;
    const inl = rec(raw, p);
    const type = str(inl.type, `${p}.type`);
    if (type === "text") {
      if (typeof inl.text !== "string") refuse("malformed", `${p}.text`, "text must be a string");
    } else if (!ctx.registry.isKnownInline(type)) {
      refuse("unknown-inline", `${p}.type`, `unknown inline type "${type}"`);
    }
    if (inl.marks !== undefined) {
      list(inl.marks, `${p}.marks`).forEach((mraw, j) => {
        const mp = `${p}.marks[${j}]`;
        const mark = rec(mraw, mp);
        const mt = str(mark.type, `${mp}.type`);
        if (!ctx.registry.isKnownMark(mt)) refuse("unknown-mark", `${mp}.type`, `unknown mark type "${mt}"`);
        if (mark.attrs !== undefined) checkUrls(rec(mark.attrs, `${mp}.attrs`), `${mp}.attrs`);
      });
    }
    if (inl.attrs !== undefined) checkUrls(rec(inl.attrs, `${p}.attrs`), `${p}.attrs`);
  });
}
