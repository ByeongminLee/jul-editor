// useLinkEditor: a Mod+K popover that replaces @jul-editor/core's own
// `window.prompt` default -- as long as this hook is mounted, it registers a
// keymap entry for "Mod-k" at a priority ABOVE the built-in default keymap
// (editor.registerKeymap: highest priority wins, checked before the built-in
// entry), so pressing Mod+K opens THIS popover instead. Unmounting the hook
// (registerKeymap's own returned cleanup) restores the built-in behavior.
import { linkAt, normalizeLinkHref, sanitizeUrl, sliceContent } from "@jul-editor/core";
import type { Editor as CoreEditor, TextInline } from "@jul-editor/core";
import { useCallback, useEffect, useState } from "react";
import { useEditor } from "./hooks.js";

export interface UseLinkEditorResult {
  open: boolean;
  href: string;
  /** The selection's rect at the moment the popover opened -- for the
   * caller to position it (same convention as BubbleMenu's own `rect`). */
  rect: DOMRect | null;
  /** Opens the popover, seeded with the current selection's existing link
   * href (if any). Also callable directly (e.g. from a toolbar button), not
   * just via Mod+K. */
  openEditor(): void;
  /** Link the selection, edit the current link or insert `text` (default: trimmed URL).
   * A blank URL unlinks. An unsafe URL keeps the popover open. */
  apply(href: string, text?: string): void;
  /** Removes the link mark from the current selection and closes. */
  remove(): void;
  /** Closes without applying anything. */
  close(): void;
}

function caretLink(editor: CoreEditor) {
  const { store, selection } = editor.getState();
  if (selection?.type !== "text") return;
  const { anchor, focus } = selection;
  if (anchor.blockId !== focus.blockId || anchor.offset !== focus.offset) return;
  const span = linkAt(store.records.get(anchor.blockId)?.content ?? [], anchor.offset);
  return span && { ...span, blockId: anchor.blockId };
}

export function useLinkEditor(): UseLinkEditorResult {
  const editor = useEditor();
  const [open, setOpen] = useState(false);
  const [href, setHref] = useState("");
  const [rect, setRect] = useState<DOMRect | null>(null);

  const openEditor = useCallback(() => {
    if (!editor) return;
    const link = caretLink(editor);
    setHref(link === undefined ? String(editor.getActiveMarks().find(m => m.type === "link")?.attrs?.href ?? "") : link?.href ?? "");
    setRect(editor.getSelectionRect() ?? editor.getCaretRect());
    setOpen(true);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    // priority 1: any positive priority beats the built-in keymap's
    // DEFAULT_KEYMAP_PRIORITY (-Infinity, view/editor.ts) -- this is checked
    // BEFORE it, so the built-in handleLink/window.prompt path never runs
    // while this hook is mounted.
    return editor.registerKeymap(
      {
        "Mod-k": () => {
          openEditor();
          return true;
        },
      },
      { priority: 1 },
    );
  }, [editor, openEditor]);

  const remove = useCallback(() => {
    if (!editor) return;
    const link = caretLink(editor);
    if (link) {
      const { blockId, from, to } = link;
      const runs = sliceContent(editor.getState().store.records.get(blockId)?.content ?? [], from, to);
      editor.update(tx => {
        // the stored mark, whole: a link may carry more than its href
        for (const run of runs) for (const mark of (run as TextInline).marks ?? []) if (mark.type === "link") tx.setMark(blockId, from, to, mark, false);
        return tx;
      });
    } else if (link === undefined) editor.commands.unsetMark("link");
    setOpen(false);
  }, [editor]);

  const apply = useCallback(
    (nextHref: string, text?: string) => {
      if (!editor) return;
      const trimmed = nextHref.trim();
      if (!trimmed) return remove();
      if (!sanitizeUrl(normalizeLinkHref(trimmed), "link")) return;
      editor.commands.setLink(trimmed, text);
      setOpen(false);
    },
    [editor, remove],
  );

  const close = useCallback(() => setOpen(false), []);

  return { open, href, rect, openEditor, apply, remove, close };
}
