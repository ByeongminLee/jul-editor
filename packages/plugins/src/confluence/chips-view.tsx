"use client";

// Chip editor host. Mount once inside <Editor>: it listens for clicks on status and date chips in the
// editor root and opens a small popover beside the chip (a status list, or a date input). A choice is
// written through the store (replaceChipAt, one undo step). Read-only editors never open it.
// Keyboard: the chip is a button-like target (Enter/Space on a focused chip opens it), Escape closes
// the popover and returns focus to the chip.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Editor, Inline } from "@jul-editor/core";
import { DATE_KIND, STATUS_IDS, STATUS_KIND, dateChip, replaceChipAt, statusChip } from "./chips.js";
import type { ChipLocale, StatusId } from "./chips.js";
import { readOnlyOf } from "../view-props.js";

export interface ChipEditorHostProps {
  editor: Editor | undefined;
  locale?: ChipLocale;
  readOnly?: boolean;
  /** Visible text for the popover and its controls (defaults follow `locale`). */
  labels?: Partial<{ status: string; date: string; close: string }>;
}

interface Target {
  blockId: string;
  offset: number;
  kind: typeof STATUS_KIND | typeof DATE_KIND;
  id: string;
  rect: DOMRect;
  chip: HTMLElement;
}

const CHIP_SELECTOR = `[data-mention-kind="${STATUS_KIND}"],[data-mention-kind="${DATE_KIND}"]`;
const STATUS_LABEL: Record<ChipLocale, Record<StatusId, string>> = {
  en: { "not-started": "Not started", "in-progress": "In progress", done: "Done", "at-risk": "At risk", blocked: "Blocked" },
  ko: { "not-started": "시작 전", "in-progress": "진행 중", done: "완료", "at-risk": "주의", blocked: "막힘" },
};

/** Finds the block and UTF-16 offset of a chip element from the DOM (a mention counts as one unit). */
function locate(root: HTMLElement, chip: HTMLElement): { blockId: string; offset: number } | null {
  const block = chip.closest<HTMLElement>("[data-jul-editor-block]");
  const content = block?.querySelector<HTMLElement>("[data-jul-editor-content]") ?? block;
  if (!block || !content || !root.contains(block)) return null;
  const range = document.createRange();
  range.selectNodeContents(content);
  range.setEnd(chip, 0);
  return { blockId: block.getAttribute("data-id")!, offset: range.toString().length };
}

export function ChipEditorHost({ editor, locale = "en", readOnly, labels }: ChipEditorHostProps): ReactNode {
  const [target, setTarget] = useState<Target | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const ko = locale === "ko";
  const text = {
    status: labels?.status ?? (ko ? "상태" : "Status"),
    date: labels?.date ?? (ko ? "날짜" : "Date"),
    close: labels?.close ?? (ko ? "닫기" : "Close"),
  };

  useEffect(() => {
    if (!editor || readOnlyOf(editor, readOnly)) return;
    const root = editor.getRoot();
    const onClick = (event: MouseEvent) => {
      if (readOnlyOf(editor, readOnly)) return;
      const chip = (event.target as HTMLElement | null)?.closest<HTMLElement>(CHIP_SELECTOR);
      if (!chip || !root.contains(chip)) return;
      const where = locate(root, chip);
      if (!where) return;
      event.preventDefault();
      setTarget({
        ...where,
        kind: chip.getAttribute("data-mention-kind") as Target["kind"],
        id: chip.getAttribute("data-mention-id") ?? "",
        rect: chip.getBoundingClientRect(),
        chip,
      });
    };
    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  }, [editor, readOnly]);

  useEffect(() => {
    if (!target) return;
    popRef.current?.querySelector<HTMLElement>("button,input")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        target.chip.focus?.();
        setTarget(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [target]);

  if (!target || !editor || readOnlyOf(editor, readOnly)) return null;

  const apply = (next: Inline | null) => {
    if (next) replaceChipAt(editor, target.blockId, target.offset, next);
    setTarget(null);
  };

  return (
    <div
      ref={popRef}
      role="dialog"
      aria-label={target.kind === STATUS_KIND ? text.status : text.date}
      data-chip-popover=""
      data-kind={target.kind}
      style={{ position: "fixed", left: target.rect.left, top: target.rect.bottom + 4, zIndex: 1000 }}
    >
      {target.kind === STATUS_KIND ? (
        <div role="listbox" aria-label={text.status}>
          {STATUS_IDS.map((id) => (
            <button key={id} type="button" role="option" aria-selected={id === target.id} data-status-option={id} onClick={() => apply(statusChip(id, locale))}>
              {STATUS_LABEL[locale][id]}
            </button>
          ))}
        </div>
      ) : (
        <label>
          <span>{text.date}</span>
          <input
            type="date"
            defaultValue={target.id}
            onChange={(e) => {
              const next = e.target.value ? dateChip(e.target.value, locale) : null;
              if (next) apply(next);
            }}
          />
        </label>
      )}
      <button type="button" data-chip-close="" onClick={() => setTarget(null)}>{text.close}</button>
    </div>
  );
}
