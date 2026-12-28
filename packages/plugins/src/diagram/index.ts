import { newId } from "@jul-editor/core";
import type { SlashItem } from "../slash.js";

export { DiagramView } from "../diagram-view.js";
export type { DiagramViewProps, DiagramViewClassNames } from "../diagram-view.js";

export const diagramSlashItem: SlashItem = {
  id: "diagram",
  type: "diagram",
  title: "Diagram",
  labelKey: "slashDiagram",
  keywords: ["diagram", "mermaid", "flowchart", "다이어그램", "순서도"],
  create: (locale) => ({ id: newId(), type: "diagram", props: { code: locale === "ko" ? "flowchart LR\n  Idea[\"아이디어\"] --> Draft[\"초안\"] --> Publish[\"게시\"]" : "flowchart LR\n  Idea --> Draft --> Publish" } }),
};
