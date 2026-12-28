import { describe, expect, it } from "vitest";
import * as mod from "./index.js";

describe("@jul-editor/plugins themes entry", () => {
  it("exports the public theme surface", () => {
    expect(typeof mod.julThemes).toBe("object");
    expect(typeof mod.themeCss).toBe("function");
    expect(typeof mod.syntaxToJulTokens).toBe("function");
    expect(typeof mod.contrastRatio).toBe("function");
    expect(typeof mod.relativeLuminance).toBe("function");
    expect(typeof mod.JulThemeStyles).toBe("function");
  });
});
