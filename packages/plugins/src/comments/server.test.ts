// Server helpers for comments (node, no DOM). Checks the no-React rule for the
// "./comments/server" entry, the op builders against a plain store, and the
// hostile-input rules (every bad anchor gives null, nothing throws).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { applyOp, coreBlocks, coreInlines, coreMarks, createRegistry, fromDoc } from "@jul-editor/core";
import type { Doc, Op, Store } from "@jul-editor/core";
import { describe, expect, it } from "vitest";
import { commentMark, findCommentRanges, quoteOfRanges } from "./mark.js";
import type { WireOp } from "../collaboration/server.js";
import { commentAnchorOfSelection, commentMarkOps, removeCommentMarkOps, withoutComments } from "./server.js";

const registry = createRegistry({ blocks: coreBlocks, inlines: coreInlines, marks: [...coreMarks, commentMark] });
const text = (t: string) => [{ type: "text" as const, text: t }];
const para = (id: string, content: Doc["blocks"][number]["content"]) => ({ id, type: "paragraph", props: {}, content });
const docOf = (...blocks: Doc["blocks"]): Doc => ({ version: 1, blocks });
const apply = (store: Store, ops: Op[]): Store => ops.reduce((s, op) => applyOp(s, op, registry).store, store);
const plainOf = (store: Store, id: string) => (store.records.get(id)?.content ?? []).map((i) => (i as { text?: string }).text ?? "").join("");

describe("server entry without React", () => {
  it("imports in a fresh node process with every React specifier refused", () => {
    const loader = `export async function resolve(specifier, context, next) {
  if (/(^|\\/)react(-dom)?(\\/|$)|@jul-editor\\/react/.test(specifier)) throw new Error("React module requested: " + specifier);
  return next(specifier, context);
}`;
    const entry = fileURLToPath(new URL("./server.ts", import.meta.url));
    const script = `import(${JSON.stringify(entry)}).then((m) => { console.log("OK " + typeof m.commentMarkOps); }).catch((e) => { console.error("FAIL " + e.message); process.exit(1); });`;
    const hook = `import { register } from "node:module"; register(${JSON.stringify(`data:text/javascript,${encodeURIComponent(loader)}`)});`;
    const result = spawnSync(process.execPath, ["--import", "tsx", "--import", `data:text/javascript,${encodeURIComponent(hook)}`, "-e", script], {
      cwd: fileURLToPath(new URL("../..", import.meta.url)),
      encoding: "utf8",
    });
    expect(result.stderr).not.toContain("React module requested");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("OK function");
  });
});

describe("commentMarkOps", () => {
  it("marks the stored ranges when the text still matches the quote", () => {
    const store = fromDoc(docOf(para("p1", text("hello brave world"))), registry);
    const anchor = { type: "text" as const, quote: "brave", ranges: [{ blockId: "p1", from: 6, to: 11 }] };
    const ops = commentMarkOps(store, registry, anchor, "t1");
    expect(ops).not.toBeNull();
    expect(findCommentRanges(apply(store, ops!)).get("t1")).toEqual([{ blockId: "p1", from: 6, to: 11 }]);
  });

  it("finds the last sentence again when the block became shorter than its old range", () => {
    const store = fromDoc(docOf(para("p1", text("Short. Last one."))), registry);
    const anchor = { type: "text" as const, quote: "Last one.", ranges: [{ blockId: "p1", from: 30, to: 39 }] };
    expect(findCommentRanges(apply(store, commentMarkOps(store, registry, anchor, "t1")!)).get("t1")).toEqual([{ blockId: "p1", from: 7, to: 16 }]);
  });

  it("covers a sentence with bold and a link inside, and keeps the text", () => {
    const content = [
      { type: "text" as const, text: "Read " },
      { type: "text" as const, text: "this bold", marks: [{ type: "bold" }] },
      { type: "text" as const, text: " and " },
      { type: "text" as const, text: "a link", marks: [{ type: "link", attrs: { href: "https://example.com" } }] },
      { type: "text" as const, text: " now" },
    ];
    const store = fromDoc(docOf(para("p1", content)), registry);
    const quote = "Read this bold and a link now";
    const anchor = { type: "text" as const, quote, ranges: [{ blockId: "p1", from: 0, to: quote.length }] };
    const next = apply(store, commentMarkOps(store, registry, anchor, "t1")!);
    expect(plainOf(next, "p1")).toBe(quote);
    expect(findCommentRanges(next).get("t1")).toEqual([{ blockId: "p1", from: 0, to: quote.length }]);
    expect(next.records.get("p1")!.content!.some((i) => (i as { text?: string; marks?: { type: string }[] }).text === "a link" && (i as { marks?: { type: string }[] }).marks?.some((m) => m.type === "link"))).toBe(true);
  });

  it("anchors two overlapping comments on the same text", () => {
    let store = fromDoc(docOf(para("p1", text("hello brave world"))), registry);
    const a = { type: "text" as const, quote: "hello brave", ranges: [{ blockId: "p1", from: 0, to: 11 }] };
    const b = { type: "text" as const, quote: "brave world", ranges: [{ blockId: "p1", from: 6, to: 17 }] };
    store = apply(store, commentMarkOps(store, registry, a, "a")!);
    store = apply(store, commentMarkOps(store, registry, b, "b")!);
    expect(findCommentRanges(store).get("a")).toEqual([{ blockId: "p1", from: 0, to: 11 }]);
    expect(findCommentRanges(store).get("b")).toEqual([{ blockId: "p1", from: 6, to: 17 }]);
  });

  it("marks a multi-block selection in both blocks", () => {
    const store = fromDoc(docOf(para("p1", text("first part")), para("p2", text("second part"))), registry);
    const ranges = [
      { blockId: "p1", from: 6, to: 10 },
      { blockId: "p2", from: 0, to: 6 },
    ];
    const anchor = { type: "text" as const, quote: quoteOfRanges(store, ranges), ranges };
    expect(anchor.quote).toBe("part second");
    const next = apply(store, commentMarkOps(store, registry, anchor, "t1")!);
    expect(findCommentRanges(next).get("t1")).toEqual(ranges);
  });

  it("keeps a mention inside the range: the quote skips the mention, the marks cover the text around it", () => {
    const content = [
      { type: "text" as const, text: "Ask " },
      { type: "mention" as const, attrs: { kind: "user", id: "u1", label: "Mina" } },
      { type: "text" as const, text: " please" },
    ];
    const store = fromDoc(docOf(para("p1", content)), registry);
    const ranges = [{ blockId: "p1", from: 0, to: 12 }];
    const anchor = { type: "text" as const, quote: quoteOfRanges(store, ranges), ranges };
    expect(anchor.quote).toBe("Ask  please");
    const next = apply(store, commentMarkOps(store, registry, anchor, "t1")!);
    expect(findCommentRanges(next).get("t1")).toEqual([
      { blockId: "p1", from: 0, to: 4 },
      { blockId: "p1", from: 5, to: 12 },
    ]);
  });

  describe("text changed before the server applied it", () => {
    const anchor = { type: "text" as const, quote: "brave", ranges: [{ blockId: "p1", from: 6, to: 11 }] };

    it("moved within the block: marks the one place where the quote now sits", () => {
      const store = fromDoc(docOf(para("p1", text("brave hello world"))), registry);
      const ops = commentMarkOps(store, registry, anchor, "t1");
      expect(findCommentRanges(apply(store, ops!)).get("t1")).toEqual([{ blockId: "p1", from: 0, to: 5 }]);
    });

    it("duplicated: the quote occurs twice, so null", () => {
      const store = fromDoc(docOf(para("p1", text("brave and brave"))), registry);
      expect(commentMarkOps(store, registry, anchor, "t1")).toBeNull();
    });

    it("deleted: the quote is gone, so null", () => {
      const store = fromDoc(docOf(para("p1", text("hello world"))), registry);
      expect(commentMarkOps(store, registry, anchor, "t1")).toBeNull();
    });

    it("edited so the quote no longer occurs, so null", () => {
      const store = fromDoc(docOf(para("p1", text("hello bold world"))), registry);
      expect(commentMarkOps(store, registry, anchor, "t1")).toBeNull();
    });

    it("moved to another block of a multi-block anchor: null, no guessing", () => {
      const multi = { type: "text" as const, quote: "a b", ranges: [{ blockId: "p1", from: 0, to: 1 }, { blockId: "p2", from: 0, to: 1 }] };
      const store = fromDoc(docOf(para("p1", text("x")), para("p2", text("y")), para("p3", text("a b"))), registry);
      expect(commentMarkOps(store, registry, multi, "t1")).toBeNull();
    });
  });

  it("works for a published copy and a draft that differ, and gives null when the sentence was edited in the draft", () => {
    const published = fromDoc(docOf(para("p1", text("intro. The launch is on May 3. outro"))), registry);
    const quote = "The launch is on May 3.";
    const from = "intro. ".length;
    const anchor = { type: "text" as const, quote, ranges: [{ blockId: "p1", from, to: from + quote.length }] };
    // same sentence in the draft, moved to the front of the block
    const draftMoved = fromDoc(docOf(para("p1", text("The launch is on May 3. intro. outro"))), registry);
    // the sentence was edited in the draft
    const draftEdited = fromDoc(docOf(para("p1", text("intro. The launch is on June 3. outro"))), registry);
    const onPublished = apply(published, commentMarkOps(published, registry, anchor, "t1")!);
    expect(findCommentRanges(onPublished).get("t1")).toEqual([{ blockId: "p1", from, to: from + quote.length }]);
    expect(findCommentRanges(apply(draftMoved, commentMarkOps(draftMoved, registry, anchor, "t1")!)).get("t1")).toEqual([{ blockId: "p1", from: 0, to: quote.length }]);
    expect(commentMarkOps(draftEdited, registry, anchor, "t1")).toBeNull();
  });

  it("removeCommentMarkOps strips the thread's mark and leaves other threads alone", () => {
    let store = fromDoc(docOf(para("p1", text("hello brave world"))), registry);
    store = apply(store, commentMarkOps(store, registry, { type: "text", quote: "brave", ranges: [{ blockId: "p1", from: 6, to: 11 }] }, "t1")!);
    store = apply(store, commentMarkOps(store, registry, { type: "text", quote: "hello", ranges: [{ blockId: "p1", from: 0, to: 5 }] }, "t2")!);
    store = apply(store, removeCommentMarkOps(store, "t1"));
    expect(findCommentRanges(store).get("t1")).toBeUndefined();
    expect(findCommentRanges(store).get("t2")).toEqual([{ blockId: "p1", from: 0, to: 5 }]);
    expect(plainOf(store, "p1")).toBe("hello brave world");
  });

  describe("hostile input gives null and never throws", () => {
    const store = fromDoc(
      docOf(
        para("p1", text("hello brave world")),
        { id: "code", type: "codeBlock", props: {}, content: text("let x = 1") },
        { id: "rule", type: "divider", props: {} },
      ),
      registry,
    );
    const ok = { blockId: "p1", from: 6, to: 11 };
    const bad: Array<[string, unknown]> = [
      ["null anchor", null],
      ["undefined anchor", undefined],
      ["string anchor", "brave"],
      ["block anchor", { type: "block", blockId: "p1" }],
      ["missing quote", { type: "text", ranges: [ok] }],
      ["number quote", { type: "text", quote: 5, ranges: [ok] }],
      ["empty quote", { type: "text", quote: "", ranges: [ok] }],
      ["no ranges", { type: "text", quote: "brave" }],
      ["ranges not an array", { type: "text", quote: "brave", ranges: ok }],
      ["empty ranges", { type: "text", quote: "brave", ranges: [] }],
      ["too many ranges", { type: "text", quote: "brave", ranges: Array.from({ length: 1000 }, () => ok) }],
      ["unknown block", { type: "text", quote: "brave", ranges: [{ blockId: "nope", from: 0, to: 5 }] }],
      ["blockId not a string", { type: "text", quote: "brave", ranges: [{ blockId: 1, from: 6, to: 11 }] }],
      ["from as string", { type: "text", quote: "brave", ranges: [{ blockId: "p1", from: "6", to: 11 }] }],
      ["from equal to", { type: "text", quote: "brave", ranges: [{ blockId: "p1", from: 6, to: 6 }] }],
      ["from after to", { type: "text", quote: "brave", ranges: [{ blockId: "p1", from: 11, to: 6 }] }],
      ["negative from", { type: "text", quote: "brave", ranges: [{ blockId: "p1", from: -1, to: 5 }] }],
      ["NaN to", { type: "text", quote: "brave", ranges: [{ blockId: "p1", from: 6, to: Number.NaN }] }],
      ["out of bounds and not in the text", { type: "text", quote: "absent", ranges: [{ blockId: "p1", from: 600, to: 999 }] }],
      ["code block", { type: "text", quote: "let", ranges: [{ blockId: "code", from: 0, to: 3 }] }],
      ["void block", { type: "text", quote: "x", ranges: [{ blockId: "rule", from: 0, to: 1 }] }],
      ["range is not an object", { type: "text", quote: "brave", ranges: [null] }],
    ];
    for (const [name, anchor] of bad) {
      it(name, () => {
        expect(() => commentMarkOps(store, registry, anchor as never, "t1")).not.toThrow();
        expect(commentMarkOps(store, registry, anchor as never, "t1")).toBeNull();
      });
    }
    it("rejects a bad thread id", () => {
      expect(commentMarkOps(store, registry, { type: "text", quote: "brave", ranges: [ok] }, "")).toBeNull();
      expect(commentMarkOps(store, registry, { type: "text", quote: "brave", ranges: [ok] }, 7 as never)).toBeNull();
    });
  });
});

const mention = { type: "mention", attrs: { kind: "user", id: "u", label: "U" } };

it("rejects empty pieces after clamping and leaves mention-only pieces unmarked", () => {
  const store = fromDoc(docOf(para("p", [...text("abc"), mention])), registry);
  const mark = (from: number) => commentMarkOps(store, registry, {
    type: "text", quote: "a ", ranges: [{ blockId: "p", from: 0, to: 1 }, { blockId: "p", from, to: 9 }],
  }, "t");
  expect(mark(5)).toBeNull();
  expect(mark(3)).toMatchObject([{ id: "p", from: 0, to: 1 }]);
});

it("returns mark ops usable by core and wire", () => {
  const store = fromDoc(docOf(para("p", text("ab"))), registry);
  const add = commentMarkOps(store, registry, { type: "text", quote: "a", ranges: [{ blockId: "p", from: 0, to: 1 }] }, "t")!;
  const next = applyOp(store, add[0]!, registry).store;
  const remove = removeCommentMarkOps(next, "t");
  const ops: WireOp[] = [...add, ...remove];
  expect(ops).toHaveLength(2);
  expect(applyOp(next, remove[0]!, registry).store.records).toEqual(store.records);
});

it("strips nested comments and merges runs without mutating the document", () => {
  const marks = [{ type: "bold" }, { type: "link", attrs: { href: "https://example.org" } }];
  const comments = ["a", "b"].map((threadId) => ({ type: "comment", attrs: { threadId } }));
  const content = [{ type: "text", text: "a", marks: [...marks, ...comments] }, { type: "text", text: "b", marks }, mention];
  const doc = docOf({ ...para("p", []), children: [para("q", content)] },
    { id: "t", type: "table", props: {}, children: [{ id: "r", type: "tableRow", props: {}, children: [{ ...para("c", content), type: "tableCell" }] }] });
  const original = structuredClone(doc);
  const clean = withoutComments(doc, registry);
  const expected = [{ type: "text", text: "ab", marks }, mention];
  expect(clean.blocks[0]!.children![0]!.content).toEqual(expected);
  expect(clean.blocks[1]!.children![0]!.children![0]!.content).toEqual(expected);
  expect(doc).toEqual(original);
  expect(withoutComments(clean, registry)).toEqual(clean);
});

it("anchors backward selections and skips code and a trailing zero offset", () => {
  const store = fromDoc(docOf(para("p", [...text("ab"), mention]), { ...para("x", text("code")), type: "codeBlock" },
    para("q", text("cd")), para("end", text("ef"))), registry);
  const start = { blockId: "p", offset: 1 };
  const end = { blockId: "end", offset: 0 };
  const anchor = commentAnchorOfSelection(store, registry, { type: "text", anchor: end, focus: start });
  expect(anchor).toEqual({ type: "text", quote: "b cd", ranges: [{ blockId: "p", from: 1, to: 3 }, { blockId: "q", from: 0, to: 2 }] });
  expect(commentAnchorOfSelection(store, registry, null)).toBeNull();
  expect(commentAnchorOfSelection(store, registry, { type: "text", anchor: start, focus: start })).toBeNull();
  expect(commentAnchorOfSelection(store, registry, { type: "text", anchor: { blockId: "p", offset: 2 }, focus: { blockId: "p", offset: 3 } })).toBeNull();
});
