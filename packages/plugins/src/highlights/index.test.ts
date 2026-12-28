import { describe, expect, it } from "vitest";
import * as highlights from "./index.js";

describe("highlights index", () => {
  it("exports createJulHighlighter, LiveTokenizer and getLexer", () => {
    expect(typeof highlights.createJulHighlighter).toBe("function");
    expect(typeof highlights.LiveTokenizer).toBe("function");
    expect(typeof highlights.getLexer).toBe("function");
  });
});
