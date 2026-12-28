import { describe, expect, it } from "vitest";
import { scanFences, splitStable } from "./block-splitter.js";

describe("scanFences", () => {
  it("reports an open fence until its closer arrives", () => {
    expect(scanFences("```js\ncode")).toMatchObject({ open: true });
    expect(scanFences("```js\ncode\n```")).toMatchObject({ open: false });
    expect(scanFences("~~~\ncode")).toMatchObject({ open: true });
    expect(scanFences("~~~\ncode\n~~~")).toMatchObject({ open: false });
    expect(scanFences("no fence here")).toMatchObject({ open: false });
  });

  it("closes only with the same character", () => {
    expect(scanFences("~~~\ncode\n```")).toMatchObject({ open: true });
    expect(scanFences("```\ncode\n~~~")).toMatchObject({ open: true });
  });

  it("a longer closer closes, a shorter closer does not", () => {
    expect(scanFences("```\ncode\n````")).toMatchObject({ open: false });
    expect(scanFences("````\ncode\n```")).toMatchObject({ open: true });
    expect(scanFences("````\ncode\n````")).toMatchObject({ open: false });
  });

  it("accepts up to 3 spaces of indent on opener and closer", () => {
    expect(scanFences("   ```\ncode")).toMatchObject({ open: true });
    expect(scanFences("   ```\ncode\n   ```")).toMatchObject({ open: false });
    expect(scanFences("```\ncode\n   ```")).toMatchObject({ open: false });
  });

  it("4 spaces of indent is not a fence", () => {
    expect(scanFences("    ```\ncode")).toMatchObject({ open: false });
    expect(scanFences("```\ncode\n    ```")).toMatchObject({ open: true });
  });

  it("tracks a fence inside a list item", () => {
    expect(scanFences("- ~~~js\n  a")).toMatchObject({ open: true });
    expect(scanFences("- ~~~js\n  a\n  ~~~")).toMatchObject({ open: false });
    expect(scanFences("1. a\n   - ```\n     x\n\n     y\n     ```")).toMatchObject({ open: false });
    expect(scanFences("-\t~~~\n\ta\n\t~~~")).toMatchObject({ open: false });
  });

  it("ends an open fence with the list item that holds it", () => {
    expect(scanFences("- ~~~\n  a\n\nnext")).toMatchObject({ open: false });
    expect(scanFences("- ~~~\n  a\n~~~")).toMatchObject({ open: true });
  });
});

describe("splitStable", () => {
  it("stable is the first paragraph including its blank line", () => {
    expect(splitStable("First paragraph.\n\nSecond part")).toEqual({
      stable: "First paragraph.\n\n",
      tail: "Second part",
    });
  });

  it("text without a blank line is all tail", () => {
    expect(splitStable("Still streaming without a break")).toEqual({
      stable: "",
      tail: "Still streaming without a break",
    });
    expect(splitStable("")).toEqual({ stable: "", tail: "" });
  });

  it("heading lines behave like paragraphs", () => {
    expect(splitStable("# Title\n\nBody partial")).toEqual({
      stable: "# Title\n\n",
      tail: "Body partial",
    });
    expect(splitStable("## Title\nunder heading")).toEqual({
      stable: "",
      tail: "## Title\nunder heading",
    });
  });

  it("blank lines inside an open fence are not boundaries", () => {
    const text = "Intro\n\n```ts\nconst a = 1;\n\nconst b = 2;\n";
    expect(splitStable(text)).toEqual({
      stable: "Intro\n\n",
      tail: "```ts\nconst a = 1;\n\nconst b = 2;\n",
    });
  });

  it("a closed fence is stable once its blank line follows", () => {
    expect(splitStable("```ts\na\n\nb\n```\n\nafter")).toEqual({
      stable: "```ts\na\n\nb\n```\n\n",
      tail: "after",
    });
  });

  it("a running table is not split inside", () => {
    expect(splitStable("| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n")).toEqual({
      stable: "",
      tail: "| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n",
    });
  });

  it("a finished table is stable once a blank line ends it", () => {
    expect(splitStable("Para\n\n| a |\n|---|\n| 1 |\n\nafter")).toEqual({
      stable: "Para\n\n| a |\n|---|\n| 1 |\n\n",
      tail: "after",
    });
  });

  it("a blank line at EOF inside a list is not a boundary", () => {
    const text = "- a\n- b\n\n";
    expect(splitStable(text)).toEqual({ stable: "", tail: text });
  });

  it("stable + tail always equals the input", () => {
    const samples = [
      "A\n\nB\n\nC",
      "```\nx\n\ny\n",
      "| a |\n|---|\n| 1 |\n",
      "# H\n\n- item\n\n",
      "한글 문단\n\n다음 문단 입",
    ];
    for (const text of samples) {
      const { stable, tail } = splitStable(text);
      expect(stable + tail).toBe(text);
    }
  });
});
