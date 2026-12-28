import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { parseLineRanges } from "../workspace-paths.js";

export function RangeInput({ label, lines, maxLine, onValid, onInvalid }: { label: string; lines?: number[]; maxLine: number; onValid: (lines: number[]) => void; onInvalid: () => void }): ReactNode {
  const value = lines?.join(", ") ?? "";
  const [draft, setDraft] = useState(value);
  const emitted = useRef<string | null>(null);
  useEffect(() => {
    if (value !== emitted.current) setDraft(value);
    emitted.current = null;
  }, [value]);
  return <input aria-label={label} value={draft} placeholder="3-7, 11" onChange={(event) => {
    setDraft(event.target.value);
    const parsed = parseLineRanges(event.target.value, maxLine);
    if (parsed) { emitted.current = parsed.join(", "); onValid(parsed); }
    else onInvalid();
  }} style={{ width: 100, background: "var(--jul-editor-code-bg)", color: "var(--jul-editor-code-fg)", border: "1px solid var(--jul-editor-code-border)", borderRadius: 4, font: "inherit" }} />;
}
