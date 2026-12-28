import type { ColorToken } from "@jul-editor/core";
import { COLOR_PALETTE } from "@jul-editor/core";
import { useCallback, useEffect, useState } from "react";
import { useEditor, useEditorState } from "./hooks.js";

export interface UseColorPickerOptions {
  /** localStorage key for the recent-colors list. Defaults to a fixed
   * per-package key, so every mounted picker in an app shares one history
   * unless a caller wants several independent ones. */
  recentKey?: string;
  /** How many recent colors to remember (most-recent-first). */
  maxRecent?: number;
}

export interface UseColorPickerResult {
  palette: readonly ColorToken[];
  recent: ColorToken[];
  /** The current (collapsed-caret or uniformly-overlapped) textColor/
   * highlight color, or "default"/null when mixed or absent. */
  current: { textColor: ColorToken | null; highlight: ColorToken | null };
  /** Set the text color or clear it with null, including for the next input. */
  setTextColor(color: ColorToken | null): void;
  /** Set the highlight or clear it with null, including for the next input. */
  setHighlight(color: ColorToken | null): void;
  /** Clears BOTH textColor and highlight from the current selection. */
  clear(): void;
}

const DEFAULT_RECENT_KEY = "jul-editor:color-picker:recent";
const DEFAULT_MAX_RECENT = 5;

function readRecent(key: string): ColorToken[] {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((c): c is ColorToken => COLOR_PALETTE.includes(c as ColorToken)) : [];
  } catch {
    return []; // A disabled/corrupted storage backend just means "no recent colors", not a crash
  }
}

function writeRecent(key: string, colors: ColorToken[]): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, JSON.stringify(colors));
  } catch {
    // Quota/disabled storage -- the in-memory list still works for this session
  }
}

export function useColorPicker(opts: UseColorPickerOptions = {}): UseColorPickerResult {
  const editor = useEditor();
  const recentKey = opts.recentKey ?? DEFAULT_RECENT_KEY;
  const maxRecent = opts.maxRecent ?? DEFAULT_MAX_RECENT;
  const [recent, setRecent] = useState<ColorToken[]>([]);

  useEffect(() => setRecent(readRecent(recentKey)), [recentKey]);

  const remember = useCallback(
    (color: ColorToken) => {
      if (color === "default") return;
      setRecent((prev) => {
        const next = [color, ...prev.filter((c) => c !== color)].slice(0, maxRecent);
        writeRecent(recentKey, next);
        return next;
      });
    },
    [recentKey, maxRecent],
  );

  const textColor = useEditorState(() => editor?.getActiveMarks().find(m => m.type === "textColor")?.attrs?.color as ColorToken | undefined ?? null);
  const highlight = useEditorState(() => editor?.getActiveMarks().find(m => m.type === "highlight")?.attrs?.color as ColorToken | undefined ?? null);

  const setColor = useCallback((type: "textColor" | "highlight", color: ColorToken | null) => {
    if (!editor) return;
    if (color === null) return editor.commands.unsetMark(type);
    editor.commands.setMark({ type, attrs: { color } });
    remember(color);
  }, [editor, remember]);

  const setTextColor = useCallback((color: ColorToken | null) => setColor("textColor", color), [setColor]);
  const setHighlight = useCallback((color: ColorToken | null) => setColor("highlight", color), [setColor]);
  const clear = useCallback(() => editor?.commands.unsetMark(["textColor", "highlight"]), [editor]);

  return { palette: COLOR_PALETTE, recent, current: { textColor, highlight }, setTextColor, setHighlight, clear };
}
