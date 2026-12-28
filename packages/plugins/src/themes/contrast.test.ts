import { describe, expect, it } from "vitest";
import { contrastRatio, relativeLuminance } from "./contrast.js";

describe("relativeLuminance (WCAG)", () => {
  it("white is 1 and black is 0", () => {
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 6);
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 6);
  });

  it("uses the sRGB linearization (mid gray is about 0.2159)", () => {
    expect(relativeLuminance("#808080")).toBeCloseTo(0.2159, 3);
  });

  it("accepts upper-case hex", () => {
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 6);
  });
});

describe("contrastRatio (WCAG)", () => {
  it("black on white is 21", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 6);
  });

  it("is symmetric in its arguments", () => {
    expect(contrastRatio("#1a2b3c", "#f0e0d0")).toBeCloseTo(contrastRatio("#f0e0d0", "#1a2b3c"), 10);
  });

  it("identical colors give 1", () => {
    expect(contrastRatio("#336699", "#336699")).toBeCloseTo(1, 6);
  });

  it("mid gray on white is about 3.95", () => {
    expect(contrastRatio("#808080", "#ffffff")).toBeCloseTo(3.95, 2);
  });
});
