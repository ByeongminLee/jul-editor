// Locale and overrides for the slash menu items of this package. Every item has a unique `id`; the table
// below is keyed by it. A host passes `overrides` to replace the title or keywords of ANY item by id, e.g.
// Korean titles for the English-only items. An override title also drops `labelKey`, so react keeps it.
import type { SlashItem } from "./slash.js";

export type SlashLocale = "en" | "ko";
export interface SlashOverride {
  title?: string;
  keywords?: string[];
}

export const SLASH_TITLES: Record<string, { en: string; ko: string }> = {
  chart: { en: "Chart", ko: "차트" },
  diagram: { en: "Diagram", ko: "다이어그램" },
  "data-table": { en: "Data table", ko: "데이터 표" },
  "page-break": { en: "Page break", ko: "페이지 나누기" },
  bookmark: { en: "Bookmark", ko: "북마크" },
  "web-embed": { en: "Web embed", ko: "웹 임베드" },
  figma: { en: "Figma", ko: "피그마" },
  github: { en: "GitHub", ko: "깃허브" },
  callout: { en: "Callout", ko: "콜아웃" },
  "callout-info": { en: "Callout (info)", ko: "콜아웃 (정보)" },
  "callout-success": { en: "Callout (success)", ko: "콜아웃 (성공)" },
  "callout-warning": { en: "Callout (warning)", ko: "콜아웃 (주의)" },
  "callout-danger": { en: "Callout (danger)", ko: "콜아웃 (위험)" },
  toggle: { en: "Toggle", ko: "토글" },
  "toggle-heading-1": { en: "Toggle heading 1", ko: "토글 제목 1" },
  "toggle-heading-2": { en: "Toggle heading 2", ko: "토글 제목 2" },
  "toggle-heading-3": { en: "Toggle heading 3", ko: "토글 제목 3" },
  toc: { en: "Table of contents", ko: "목차" },
  "columns-2": { en: "2 columns", ko: "2단" },
  "columns-3": { en: "3 columns", ko: "3단" },
  "status-not-started": { en: "Status: Not started", ko: "상태: 시작 전" },
  "status-in-progress": { en: "Status: In progress", ko: "상태: 진행 중" },
  "status-done": { en: "Status: Done", ko: "상태: 완료" },
  "status-at-risk": { en: "Status: At risk", ko: "상태: 주의" },
  "status-blocked": { en: "Status: Blocked", ko: "상태: 막힘" },
  "date-chip": { en: "Date", ko: "날짜" },
  "child-pages": { en: "Child pages", ko: "하위 페이지" },
  "page-include": { en: "Include page", ko: "문서 끌어오기" },
  "decision-open": { en: "Decision (open)", ko: "결정 (미정)" },
  "decision-decided": { en: "Decision (decided)", ko: "결정 (확정)" },
  "code-workspace": { en: "Code Workspace", ko: "코드 작업 공간" },
};

/**
 * Returns the items with titles in `locale` and any per-id overrides applied. Keywords are replaced
 * when an override gives them, so a host can add Korean search terms to any item.
 */
export function localizeSlashItems<T extends Pick<SlashItem, "title" | "keywords" | "type" | "id" | "labelKey">>(
  items: T[],
  locale: SlashLocale = "en",
  overrides: Record<string, SlashOverride> = {},
): T[] {
  return items.map((item) => {
    const key = item.id ?? item.type;
    const override = overrides[key] ?? {};
    const base = SLASH_TITLES[key]?.[locale];
    const title = override.title ?? base ?? item.title;
    const keywords = override.keywords ?? item.keywords;
    const sample = key === "chart" || key === "diagram" || key === "data-table";
    const create = sample && "create" in item && typeof item.create === "function" ? item.create : undefined;
    if (!create && title === item.title && keywords === item.keywords) return item;
    // An overridden title must win over react's labelKey lookup, so drop the key for that item.
    const next = { ...item, title, keywords, ...(create && { create: (language = locale) => create(language) }) };
    if (override.title !== undefined) delete next.labelKey;
    return next;
  });
}
