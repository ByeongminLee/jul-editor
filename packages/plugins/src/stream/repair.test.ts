import { fromMarkdown } from "@jul-editor/core/serde";
import { describe, expect, it } from "vitest";
import { scanFences } from "./block-splitter.js";
import { repairTail } from "./repair.js";

function containsLink(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsLink);
  if (value && typeof value === "object") {
    if ((value as { type?: unknown }).type === "link") return true;
    return Object.values(value).some(containsLink);
  }
  return false;
}

describe("repairTail: fences", () => {
  it("closes an unclosed fence and leaves its content untouched", () => {
    const tail = "```ts\nconst a = '**x**';\n";
    const repaired = repairTail(tail);
    expect(repaired.startsWith(tail)).toBe(true);
    expect(scanFences(repaired)).toMatchObject({ open: false });
  });

  it("does not repair markup inside an unclosed fence", () => {
    const repaired = repairTail("```\n**bold\n");
    expect(repaired.startsWith("```\n**bold\n")).toBe(true);
    expect(repaired).not.toContain("**bold**");
    expect(scanFences(repaired)).toMatchObject({ open: false });
  });
});

describe("repairTail: inline markers", () => {
  it("closes bold", () => {
    expect(repairTail("**bold")).toBe("**bold**");
  });

  it("closes emphasis", () => {
    expect(repairTail("*it")).toBe("*it*");
  });

  it("closes inline code", () => {
    expect(repairTail("`code")).toBe("`code`");
  });

  it("closes strikethrough", () => {
    expect(repairTail("~~x")).toBe("~~x~~");
  });

  it("only repairs the last paragraph", () => {
    expect(repairTail("x *y*\n\nthen **open")).toBe("x *y*\n\nthen **open**");
  });

  it("does not treat intraword underscores as emphasis", () => {
    expect(repairTail("snake_case_name")).toBe("snake_case_name");
  });

  it.each(["한글_한글", "한글__한글", "a__b", "a___b", "é_é", "𠮷_𠮷"])("leaves the intraword underscores of %s alone", (text) => {
    expect(repairTail(text)).toBe(text);
  });

  it("still closes an underscore marker at a word start", () => {
    expect(repairTail("한글 _한글_한")).toBe("한글 _한글_한_");
    expect(repairTail("(__한글")).toBe("(__한글__");
  });
});

describe("repairTail: links", () => {
  it("closes the link target", () => {
    expect(repairTail("[text](http://a")).toBe("[text](http://a)");
  });

  it("does not leave a dangling bracket that parses as a link", () => {
    const repaired = repairTail("see [text");
    expect(containsLink(fromMarkdown(repaired).doc.blocks)).toBe(false);
  });
});

describe("repairTail: unfinished mentions", () => {
  const full = "Ask [@Private title](jul-editor:page/1)";

  it("shows nothing of a mention until its target is complete", () => {
    for (let end = full.indexOf("@"); end < full.length; end++) {
      expect(repairTail(full.slice(0, end + 1)).includes("@"), full.slice(0, end + 1)).toBe(end === full.length - 1);
    }
    expect(repairTail(full)).toBe(full);
  });

  it.each([
    "**[@Private",
    "[#Private",
    "[@Private [a] title]",
    "[@Private\ntitle",
    "[Private](jul-editor:pa",
    "- a\n\n    - [@Private",
  ])("holds back %j", (tail) => {
    expect(repairTail(tail)).not.toContain("Private");
  });

  it("releases text that turns out not to be a mention", () => {
    expect(repairTail("[@bob] said")).toBe("[@bob] said");
    expect(repairTail("- [@bob\n- next")).toContain("next");
  });
});

describe("repairTail: fences in lists", () => {
  it("closes the fence inside its item", () => {
    expect(repairTail("- ~~~js\n  a")).toBe("- ~~~js\n  a\n  ~~~");
  });

  it("repairs the paragraph that ends an item with an open fence", () => {
    expect(repairTail("- ~~~\n  a\n\nnext **bold")).toBe("- ~~~\n  a\n\nnext **bold**");
  });
});

describe("repairTail: balanced input", () => {
  it("leaves already balanced text unchanged", () => {
    const text = "plain **bold** and `code` and ~~x~~ and [a](http://x) and *em*";
    expect(repairTail(text)).toBe(text);
  });

  it("empty input stays empty", () => {
    expect(repairTail("")).toBe("");
  });
});
