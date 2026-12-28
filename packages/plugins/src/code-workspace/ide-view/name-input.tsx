import type { ReactNode } from "react";

/** Inline name editor shared by the tree's create and rename rows. The caller owns the wrapper element. */
export function NameInput({ ariaLabel, value, onChange, onCommit, onCancel, saveLabel, saveTitle }: { ariaLabel: string; value: string; onChange: (value: string) => void; onCommit: () => void; onCancel: () => void; saveLabel: string; saveTitle: string }): ReactNode {
  return <>
    <input autoFocus aria-label={ariaLabel} value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); onCommit(); }
        if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.stopPropagation(); onCancel(); }
      }} style={{ width: "100%" }} />
    <button type="button" aria-label={saveLabel} title={saveTitle} onClick={onCommit}>↵</button>
  </>;
}
