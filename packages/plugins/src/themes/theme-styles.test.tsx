// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { JulThemeStyles } from "./theme-styles.js";
import { themeCss } from "./theme-to-css.js";
import { julThemes } from "./themes.js";

afterEach(cleanup);

describe("JulThemeStyles", () => {
  it("renders a <style> whose textContent equals themeCss(julThemes.jul)", () => {
    const { container } = render(<JulThemeStyles theme={julThemes.jul} />);
    const style = container.querySelector("style");
    expect(style).not.toBeNull();
    expect(style!.textContent).toBe(themeCss(julThemes.jul));
  });
});
