import { useEffect, useState } from "react";
import { useEditor } from "@jul-editor/react";
import { createLowlightHighlighter } from "@jul-editor/plugins/code";
import { createJulHighlighter } from "@jul-editor/plugins/highlights";
import { JulThemeStyles, julThemes, type JulThemeName } from "@jul-editor/plugins/themes";

import { useSiteSettings } from "../../app/site-settings.js";

export default function HighlightSetup() {
  const { locale, theme: mode } = useSiteSettings();
  const editor = useEditor();
  const [theme, setTheme] = useState<JulThemeName>("jul");
  useEffect(() => editor?.registerHighlighter(createJulHighlighter({ fallback: createLowlightHighlighter() })), [editor]);
  return <div className="docs-demo-toolbar">
    <JulThemeStyles theme={julThemes[theme]} scope=".docs-live.docs-highlight-demo" mode={mode} />
    <label>{locale === "ko" ? "테마 " : "Palette "}
      <select value={theme} onChange={(event) => setTheme(event.target.value as JulThemeName)}>
        {Object.keys(julThemes).map((name) => <option key={name}>{name}</option>)}
      </select>
    </label>
  </div>;
}
