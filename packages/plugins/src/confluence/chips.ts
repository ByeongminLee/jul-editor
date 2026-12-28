// Inline chips: a status chip (text + one of five colors) and a date chip (ISO date shown as
// "2026년 12월 24일 (목)" / "Dec 24, 2026 (Thu)"). Both are mention-kind inlines, not new inline types:
// core already draws a mention's text, keeps it atomic, and serializes kind/id/label in HTML, JSON and
// Markdown (`[label](jul-editor:status/done)`). So the text survives every format; the color rides on
// `data-mention-id` and is mirrored by CSS (see confluence-css.ts). Color is never the only signal:
// the label carries the meaning.
import { newId } from "@jul-editor/core";
import type { Editor, Inline } from "@jul-editor/core";
import type { SlashItem } from "../slash.js";

export type ChipLocale = "en" | "ko";

// Namespaced kinds: a host may register its own mention kind called "date" or "status", and it must
// never be read as a chip. Only these two strings mark a chip.
export const STATUS_KIND = "confluence.status";
export const DATE_KIND = "confluence.date";
export const STATUS_IDS = ["not-started", "in-progress", "done", "at-risk", "blocked"] as const;
export type StatusId = (typeof STATUS_IDS)[number];

const STATUS_LABELS: Record<StatusId, { en: string; ko: string }> = {
  "not-started": { en: "Not started", ko: "시작 전" },
  "in-progress": { en: "In progress", ko: "진행 중" },
  done: { en: "Done", ko: "완료" },
  "at-risk": { en: "At risk", ko: "주의" },
  blocked: { en: "Blocked", ko: "막힘" },
};

export function isStatusId(value: unknown): value is StatusId {
  return typeof value === "string" && (STATUS_IDS as readonly string[]).includes(value);
}

/** A status chip inline. The label is stored in the document, so it reads the same without the plugin. */
export function statusChip(id: StatusId, locale: ChipLocale = "en"): Inline {
  return { type: "mention", attrs: { kind: STATUS_KIND, id, label: STATUS_LABELS[id][locale] } };
}

const KO_WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parses `YYYY-MM-DD` and checks it is a real calendar day; null otherwise. */
export function parseIsoDate(value: string): { y: number; m: number; d: number; weekday: number } | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return { y, m, d, weekday: date.getUTCDay() };
}

/** Korean "2026년 12월 24일 (목)" or English "Dec 24, 2026 (Thu)". Computed in UTC so no timezone shifts the day. */
export function formatDateLabel(iso: string, locale: ChipLocale = "en"): string | null {
  const p = parseIsoDate(iso);
  if (!p) return null;
  return locale === "ko"
    ? `${p.y}년 ${p.m}월 ${p.d}일 (${KO_WEEKDAYS[p.weekday]})`
    : `${EN_MONTHS[p.m - 1]} ${p.d}, ${p.y} (${EN_WEEKDAYS[p.weekday]})`;
}

/** A date chip inline; null for an invalid ISO date (the caller keeps its old value). */
export function dateChip(iso: string, locale: ChipLocale = "en"): Inline | null {
  const label = formatDateLabel(iso, locale);
  return label ? { type: "mention", attrs: { kind: DATE_KIND, id: iso, label } } : null;
}

/** Reads a chip inline's kind and id, or null for anything else (plain text, a user mention). */
export function chipOf(inline: Inline | undefined): { kind: typeof STATUS_KIND | typeof DATE_KIND; id: string; label: string } | null {
  if (!inline || inline.type !== "mention") return null;
  const attrs = (inline as { attrs: { kind: string; id: string; label: string } }).attrs;
  return attrs.kind === STATUS_KIND || attrs.kind === DATE_KIND ? { kind: attrs.kind, id: attrs.id, label: attrs.label } : null;
}

/**
 * Replaces the chip at `offset` (a mention counts as one UTF-16 unit) of a text block with `next`,
 * through the store (one undo step). Returns false if the chip is missing or no longer matches `expected`.
 */
export function replaceChipAt(editor: Editor, blockId: string, offset: number, next: Inline, expected?: { kind: string; id: string }): boolean {
  const rec = editor.getState().store.records.get(blockId);
  if (!rec || !rec.content) return false;
  let at = 0;
  for (const inline of rec.content) {
    const width = inline.type === "text" ? (inline as { text: string }).text.length : 1;
    if (at === offset) {
      const chip = chipOf(inline);
      if (!chip || (expected && (chip.kind !== expected.kind || chip.id !== expected.id))) return false;
      editor.update((tx) => tx.replaceContent(blockId, offset, offset + 1, [next]));
      return true;
    }
    at += width;
  }
  return false;
}

/** Slash items insert a paragraph holding one chip. The chip's stored label uses `locale`. */
export function statusSlashItems(locale: ChipLocale = "en"): Array<SlashItem & { id: string }> {
  return STATUS_IDS.map((id) => ({
    id: `status-${id}`,
    type: "paragraph",
    title: `Status: ${STATUS_LABELS[id].en}`,
    keywords: ["status", "chip", "state", "상태", "칩", "진행", STATUS_LABELS[id].ko, STATUS_LABELS[id].en.toLowerCase()],
    create: () => ({ id: newId(), type: "paragraph", props: {}, content: [statusChip(id, locale)] }),
  }));
}

export function dateSlashItem(locale: ChipLocale = "en"): SlashItem & { id: string } {
  return {
    id: "date-chip",
    type: "paragraph",
    title: "Date",
    keywords: ["date", "chip", "day", "날짜", "일자", "칩", "오늘"],
    create: () => {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; // local day, not UTC
      return { id: newId(), type: "paragraph", props: {}, content: [dateChip(today, locale)!] };
    },
  };
}
