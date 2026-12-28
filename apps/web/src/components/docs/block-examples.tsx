import type { Doc } from "@jul-editor/core";
import { Editor } from "@jul-editor/react";
import { calloutPlugin, CALLOUT_CSS } from "@jul-editor/plugins/callout";
import { columnsPlugin, COLUMNS_CSS } from "@jul-editor/plugins/columns";
import { tocPlugin, TOC_CSS } from "@jul-editor/plugins/toc";
import { togglePlugin, TOGGLE_CSS } from "@jul-editor/plugins/toggle";
import { BookmarkView, createLinkBlocks, createStaticMetadata, IframeView, LinkContextProvider, linkSlashItems } from "@jul-editor/plugins/links";

import "../../styles/docs-review.css";

export function NotionCanvas({ locale }: { locale: "ko" | "en" }) {
  const ko = locale === "ko";
  const txt = (text: string) => [{ type: "text" as const, text }];
  const doc: Doc = { version: 1, blocks: [
    { id: "outline", type: "toc", props: {} },
    { id: "title", type: "heading", props: { level: 2 }, content: txt(ko ? "출시 계획" : "Launch plan") },
    { id: "milestone", type: "callout", props: { icon: "📅", color: "info" }, content: txt(ko ? "금요일에 출시합니다." : "Launch is scheduled for Friday.") },
    { id: "tasks", type: "toggle", props: { open: true }, content: txt(ko ? "팀별 할 일" : "Team checklist"), children: [
      { id: "teams", type: "columns", props: {}, children: [
        { id: "design", type: "column", props: {}, children: [{ id: "copy", type: "paragraph", props: {}, content: txt(ko ? "디자인 · 문구 검토" : "Design · Review copy") }] },
        { id: "engineering", type: "column", props: {}, children: [{ id: "test", type: "paragraph", props: {}, content: txt(ko ? "개발 · 빌드 테스트" : "Engineering · Test build") }] },
      ] },
    ] },
  ] };
  return <div className="docs-live docs-notion-example"><style>{[CALLOUT_CSS, TOGGLE_CSS, TOC_CSS, COLUMNS_CSS].join("\n")}</style>
    <Editor defaultValue={doc} locale={locale} className="editor-instance">
      <Editor.Plugin {...calloutPlugin} /><Editor.Plugin {...togglePlugin} /><Editor.Plugin {...tocPlugin} /><Editor.Plugin {...columnsPlugin} />
      <Editor.Content className="editor-content docs-demo-content" /><Editor.SlashMenu />
    </Editor></div>;
}

const iframePolicy = { allowedOrigins: [] };
const blocks = createLinkBlocks(iframePolicy);
const repo = "https://github.com/ByeongminLee/jul-editor";
const linkDoc: Doc = { version: 1, blocks: [
  { id: "project", type: "bookmark", props: { url: repo } },
  { id: "embed", type: "iframe", props: {} },
] };
const fetchMetadata = createStaticMetadata({ [repo]: { title: "JulEditor", siteName: "GitHub", description: "@jul-editor/core · @jul-editor/react · @jul-editor/plugins" } });
export function LinksCanvas({ locale }: { locale: "ko" | "en" }) {
  return <div className="docs-live"><LinkContextProvider value={{ iframePolicy, fetchMetadata }}>
    <Editor defaultValue={linkDoc} locale={locale} className="editor-instance">
      <Editor.Plugin blocks={blocks} renderers={{ bookmark: BookmarkView, iframe: IframeView }} slashItems={linkSlashItems} />
      <Editor.Content className="editor-content docs-demo-content" /><Editor.SlashMenu />
    </Editor></LinkContextProvider></div>;
}
