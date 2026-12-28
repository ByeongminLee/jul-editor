import { describe, expect, it } from "vitest";

describe("./index.js public surface", () => {
  it("exports the streaming API", async () => {
    const mod = await import("./index.js");
    expect(typeof mod.StreamingDoc).toBe("function");
    expect(typeof mod.splitStable).toBe("function");
    expect(typeof mod.scanFences).toBe("function");
    expect(typeof mod.repairTail).toBe("function");
    expect(typeof mod.StreamingMarkdownView).toBe("function");
    expect(typeof mod.STREAM_CSS).toBe("string");
  });
});
