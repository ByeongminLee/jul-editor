"use client";

// Chip editor host. Mount once inside <Editor>: it listens for clicks on status and date chips in the
// editor root and opens a small popover beside the chip (a status list, or a date input). A choice is
// written through the store (replaceChipAt, one undo step). Read-only editors never open it.
// Keyboard: the chip is a button-like target (Enter/Space on a focused chip opens it), Escape closes
// the popover and returns focus to the chip.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { pointFromDOM } from "@jul-editor/core";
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
  const parent = chip.parentNode;
  if (!parent || !root.contains(chip)) return null;
  return pointFromDOM(root, parent, Array.prototype.indexOf.call(parent.childNodes, chip));
}

function enableChip(chip: HTMLElement): void {
  chip.tabIndex = 0;
  chip.setAttribute("role", "button");
  chip.setAttribute("aria-haspopup", "dialog");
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
    setTarget(null);
    if (!editor || readOnly) return;
    const root = editor.getRoot();
    const decorate = (node: HTMLElement, disabled = editor.isReadOnly()) => {
      const chips = node.matches(CHIP_SELECTOR) ? [node] : node.querySelectorAll<HTMLElement>(CHIP_SELECTOR);
      for (const chip of chips) {
        if (chip.closest("[data-jul-editor-root],[data-jul-editor-view]") !== root) continue;
        if (disabled) {
          chip.removeAttribute("role");
          chip.removeAttribute("tabindex");
          chip.removeAttribute("aria-haspopup");
        } else enableChip(chip);
      }
    };
    decorate(root);
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        if (change.type === "attributes" && change.target === root) {
          decorate(root);
          if (editor.isReadOnly()) setTarget(null);
        }
        for (const node of change.addedNodes) if (node instanceof HTMLElement) decorate(node);
      }
    });
    observer.observe(root, { childList: true, subtree: true, attributeFilter: ["contenteditable"] });
    const open = (event: MouseEvent | KeyboardEvent) => {
      if (editor.isReadOnly()) return;
      const chip = (event.target as HTMLElement | null)?.closest<HTMLElement>(CHIP_SELECTOR);
      if (!chip || chip.closest("[data-jul-editor-root],[data-jul-editor-view]") !== root) return;
      if ("key" in event && (event.isComposing || (event.key !== "Enter" && event.key !== " "))) {
        // The editor would run Delete, arrows and the like on its own selection, not on the focused chip.
        const erase = event.key === "Delete" || event.key === "Backspace";
        if (erase || (event.key !== "Tab" && !event.metaKey && !event.ctrlKey)) event.stopPropagation();
        return;
      }
      const where = locate(root, chip);
      if (!where) return;
      event.preventDefault();
      if ("key" in event) event.stopPropagation();
      setTarget({
        ...where,
        kind: chip.getAttribute("data-mention-kind") as Target["kind"],
        id: chip.getAttribute("data-mention-id") ?? "",
        rect: chip.getBoundingClientRect(),
        chip,
      });
    };
    root.addEventListener("click", open);
    root.addEventListener("keydown", open, true);
    return () => {
      observer.disconnect();
      decorate(root, true);
      root.removeEventListener("click", open);
      root.removeEventListener("keydown", open, true);
    };
  }, [editor, readOnly]);

  useEffect(() => {
    if (!target) return;
    popRef.current?.querySelector<HTMLElement>('[aria-selected="true"], input')?.focus();
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTarget(null);
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [target]);

  if (!target || !editor || readOnlyOf(editor, readOnly)) return null;

  const apply = (next: Inline | null) => {
    const content = target.chip.closest("[data-jul-editor-content]");
    const index = content ? Array.from(content.querySelectorAll(CHIP_SELECTOR)).indexOf(target.chip) : -1;
    const changed = next && replaceChipAt(editor, target.blockId, target.offset, next, target);
    setTarget(null);
    const chip = changed ? content?.querySelectorAll<HTMLElement>(CHIP_SELECTOR)[index] : target.chip;
    if (chip?.isConnected) {
      enableChip(chip);
      chip.focus();
    }
  };

  return (
    <div
      ref={popRef}
      role="dialog"
      aria-label={target.kind === STATUS_KIND ? text.status : text.date}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          apply(null);
        }
      }}
      data-chip-popover=""
      data-kind={target.kind}
      style={{ left: target.rect.left, top: target.rect.bottom + 4 }}
    >
      <style>{":where([data-chip-popover]) { position: fixed; z-index: 1000; }"}</style>
      {target.kind === STATUS_KIND ? (
        <div role="listbox" aria-label={text.status} onKeyDown={(e) => {
          const option = e.target as HTMLButtonElement;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            option.click();
          } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const next = e.key === "ArrowDown" ? option.nextElementSibling : option.previousElementSibling;
            (next as HTMLElement | null)?.focus();
          }
        }}>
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
      <button type="button" data-chip-close="" onClick={() => apply(null)}>{text.close}</button>
    </div>
  );
}
