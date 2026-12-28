import type { Registry } from "./schema.js";
import { sanitizeImageSource, sanitizeUrl } from "./url.js";
import { isValidVersion } from "./version.js";

export interface Issue {
  kind: "unknown-mark" | "disallowed-child" | "parent-violation" | "content-on-none" | "missing-id" | "duplicate-id"
    | "malformed" | "invalid-version" | "unknown-block" | "unknown-inline" | "unsafe-url";
  blockId?: string;
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Checks document structure. Strict mode also reports unregistered types and unsafe URLs. */
export function validateDoc(input: unknown, registry: Registry, opts: { strict?: boolean } = {}): Issue[] {
  const issues: Issue[] = [];
  const seenIds = new Set<string>();

  function malformed(message: string, blockId?: string) {
    issues.push({ kind: "malformed", message, blockId });
  }

  function checkInline(inl: unknown, blockId: string) {
    if (!isRecord(inl) || typeof inl.type !== "string" || !inl.type) return malformed("invalid inline", blockId);
    if (inl.attrs !== undefined && !isRecord(inl.attrs)) malformed("invalid inline attrs", blockId);
    if (inl.type === "text" && typeof inl.text !== "string") malformed("expected text string", blockId);
    if (inl.type === "mention") {
      const attrs = inl.attrs;
      if (!isRecord(attrs) || typeof attrs.kind !== "string" || typeof attrs.id !== "string" || typeof attrs.label !== "string") {
        malformed("expected mention kind, id and label strings", blockId);
      }
    }
    if (opts.strict && !registry.isKnownInline(inl.type)) {
      issues.push({ kind: "unknown-inline", blockId, message: `unknown inline type "${inl.type}"` });
    }
    if (inl.marks === undefined) return;
    if (!Array.isArray(inl.marks)) return malformed("expected marks array", blockId);
    for (const mark of inl.marks) {
      if (!isRecord(mark) || typeof mark.type !== "string" || !mark.type) {
        malformed("invalid mark", blockId);
        continue;
      }
      if (!registry.isKnownMark(mark.type)) {
        issues.push({ kind: "unknown-mark", blockId, message: `unknown mark type "${mark.type}" on block ${blockId}` });
      }
      if (mark.attrs !== undefined && !isRecord(mark.attrs)) malformed("invalid mark attrs", blockId);
      else if (mark.type === "link") {
        const href = mark.attrs?.href;
        if (typeof href !== "string") malformed("expected link href string", blockId);
        else if (opts.strict && sanitizeUrl(href, "link") === null) {
          issues.push({ kind: "unsafe-url", blockId, message: "unsafe link href" });
        }
      }
    }
  }

  function walk(block: unknown, containerType: string | null) {
    if (!isRecord(block) || typeof block.type !== "string" || !block.type) return malformed("invalid block");
    const id = typeof block.id === "string" ? block.id : "";
    if (!id) {
      issues.push({ kind: "missing-id", message: "block missing id" });
    } else if (seenIds.has(id)) {
      issues.push({ kind: "duplicate-id", blockId: id, message: `duplicate id "${id}"` });
    } else {
      seenIds.add(id);
    }

    const spec = registry.blocks.get(block.type);
    if (opts.strict && !spec) {
      issues.push({ kind: "unknown-block", blockId: id, message: `unknown block type "${block.type}"` });
    }
    // missing props are not an issue: normalizeDoc fills the defaults in
    const props = block.props ?? {};
    if (!isRecord(props)) malformed("expected block props object", id);
    else if (block.type === "image" || block.type === "attachment" || block.type === "embed") {
      const key = block.type === "embed" ? "url" : "src";
      const url = props[key];
      if (url !== undefined && typeof url !== "string") malformed(`expected ${key} string`, id);
      else if (opts.strict && typeof url === "string") {
        const safe = block.type === "image" ? sanitizeImageSource(url) : sanitizeUrl(url, key === "url" ? "link" : "image");
        if (safe === null) issues.push({ kind: "unsafe-url", blockId: id, message: `unsafe ${block.type} ${key}` });
      }
    }
    if (Array.isArray(block.content)) {
      for (const inl of block.content) checkInline(inl, id);
    } else if (block.content !== undefined) malformed("expected content array", id);

    if (spec) {
      if (spec.content === "none" && block.content !== undefined) {
        issues.push({
          kind: "content-on-none",
          blockId: id,
          message: `block ${id} of type "${block.type}" has content but content kind is "none"`,
        });
      }
      if (spec.parent && (containerType === null || !spec.parent.includes(containerType))) {
        issues.push({
          kind: "parent-violation",
          blockId: id,
          message: `block ${id} of type "${block.type}" requires parent in [${spec.parent.join(", ")}] but found ${containerType ?? "root"}`,
        });
      }
    }

    if (block.children === undefined) return;
    if (!Array.isArray(block.children)) return malformed("expected children array", id);
    for (const child of block.children) {
      if (spec && isRecord(child) && typeof child.type === "string") {
        const allowed = spec.children === "any" || (Array.isArray(spec.children) && spec.children.includes(child.type));
        if (!allowed) {
          issues.push({
            kind: "disallowed-child",
            blockId: id,
            message: `block ${id} of type "${block.type}" does not allow child type "${child.type}"`,
          });
        }
      }
      walk(child, block.type);
    }
  }

  if (!isRecord(input)) return [{ kind: "malformed", message: "expected document object" }];
  if (!isValidVersion(input.version)) issues.push({ kind: "invalid-version", message: "invalid document version" });
  if (!Array.isArray(input.blocks)) malformed("expected blocks array");
  else for (const b of input.blocks) walk(b, null);
  return issues;
}
