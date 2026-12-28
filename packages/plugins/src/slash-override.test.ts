// Every slash item of this package has a unique id, a Korean title, and can be overridden by a host by id.
// A Korean query finds an overridden item through the react package's own matcher (filterSlashItems).
import { filterSlashItems } from "@jul-editor/react";
import { describe, expect, it } from "vitest";
import { calloutVariantSlashItems } from "./callout/block.js";
import { localizeSlashItems, SLASH_TITLES } from "./slash-titles.js";
import { pluginSlashItems } from "./slash.js";
import { toggleHeadingSlashItems } from "./toggle/block.js";
import { confluenceSlashItems } from "./confluence/index.js";
import { statusSlashItems, dateSlashItem } from "./confluence/chips.js";

const ALL = [...pluginSlashItems, ...calloutVariantSlashItems, ...toggleHeadingSlashItems, ...confluenceSlashItems("ko")];
const idOf = (item: { id?: string; type: string }) => item.id ?? item.type;

describe("slash items: stable ids, Korean titles, overridable by id", () => {
  it.each([
    ["chart", "Month,Visitors", "월,방문자 수"],
    ["diagram", "Idea --> Draft --> Publish", "아이디어"],
    ["data-table", "Name,Role", "이름,역할"],
  ])("localizes new %s samples without changing existing blocks", (id, en, ko) => {
    const item = pluginSlashItems.find((entry) => entry.id === id)!;
    const saved = item.create();
    const localized = localizeSlashItems([item], "ko", { [id]: { title: item.title } })[0]!;
    expect(JSON.stringify(localized.create().props)).toContain(ko);
    expect(localized.create().props).toEqual(item.create("ko").props);
    expect(localized.create("en").props).toEqual(saved.props);
    expect(item.create().props).toEqual(saved.props);
    expect(JSON.stringify(saved.props)).toContain(en);
  });

  it("every item has a unique id", () => {
    const ids = ALL.map(idOf);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every item has a title table entry, so Korean shows no English fallback", () => {
    for (const item of ALL) expect(SLASH_TITLES[idOf(item)], idOf(item)).toBeDefined();
    const ko = localizeSlashItems(ALL, "ko");
    for (const item of ko) expect(item.title, item.id).toMatch(/[가-힣]/);
  });

  it("a host overrides title and keywords of EVERY item by id, and Korean search finds each one", () => {
    const overrides = Object.fromEntries(ALL.map((item) => [idOf(item), { title: `고침 ${idOf(item)}`, keywords: [`호스트${idOf(item)}`] }]));
    const out = localizeSlashItems(ALL, "ko", overrides);
    expect(out.every((item, i) => item.title === `고침 ${idOf(ALL[i]!)}`)).toBe(true);
    expect(out.some((item) => "labelKey" in item && item.labelKey)).toBe(false);
    // Korean query prefix shared by every overridden title: each item must come back.
    expect(filterSlashItems(out, "고침")).toHaveLength(out.length);
    // Keyword-only override: the title stays Korean, the new keyword finds it.
    const keyOnly = localizeSlashItems(ALL, "ko", { toc: { keywords: ["내용차례"] } });
    expect(filterSlashItems(keyOnly, "내용").map(idOf)).toEqual(["toc"]);
  });
});

describe("chip slash items use the plugin locale for their stored label", () => {
  it("ko gives Korean chip text, en gives English", () => {
    const koText = (statusSlashItems("ko")[2]!.create().content as Array<{ attrs?: { label: string } }>)[0]!.attrs!.label;
    const enText = (statusSlashItems("en")[2]!.create().content as Array<{ attrs?: { label: string } }>)[0]!.attrs!.label;
    expect(koText).toBe("완료");
    expect(enText).toBe("Done");
    const dateKo = (dateSlashItem("ko").create().content as Array<{ attrs?: { label: string } }>)[0]!.attrs!.label;
    expect(dateKo).toMatch(/\d{4}년 \d{1,2}월 \d{1,2}일 \(.\)/);
  });
});
