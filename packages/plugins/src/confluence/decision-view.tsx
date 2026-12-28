"use client";

// Decision renderer (decorated block). In editing mode it mounts into the block's decoration slot beside
// the editable text and renders only the chrome: a button that toggles decided/open, labelled with text.
// The button is disabled when readOnly, and every change goes through updateProps (the store).
import type { ReactNode } from "react";
import { readOnlyOf } from "../view-props.js";
import type { PluginViewProps } from "../view-props.js";

export function DecisionView({ block, editor, readOnly, updateProps, locale }: PluginViewProps): ReactNode {
  const locked = readOnlyOf(editor, readOnly);
  const decided = block.props.decided === true;
  const ko = locale === "ko";
  const label = decided ? (ko ? "결정됨" : "Decided") : (ko ? "미정" : "Open");
  const mark = decided ? "\u2713" : "\u25CB";
  return (
    <button
      type="button"
      data-decision-toggle=""
      data-decided={decided}
      aria-pressed={decided}
      disabled={locked || !updateProps}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (!locked) updateProps?.({ decided: decided ? undefined : true });
      }}
    >
      <span aria-hidden="true">{mark}</span> {label}
    </button>
  );
}
