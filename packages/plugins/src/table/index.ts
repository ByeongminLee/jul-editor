import { newId } from "@jul-editor/core";
import type { SlashItem } from "../slash.js";

export { DataTableView } from "../data-table-view.js";
export type { DataTableViewProps, DataTableViewClassNames } from "../data-table-view.js";
export { ResolveDataProvider, useResolveData } from "../resolve-data-context.js";
export { createFetchResolveData, readDataSource } from "../data/resolve-data.js";
export type { DataSource, ResolveData } from "../data/resolve-data.js";

export const dataTableSlashItem: SlashItem = {
  id: "data-table",
  type: "dataTable",
  title: "Data table",
  labelKey: "slashDataTable",
  keywords: ["table", "data", "csv", "표", "데이터", "표 데이터"],
  create: (locale) => ({ id: newId(), type: "dataTable", props: { source: { type: "inline", csv: locale === "ko" ? "이름,역할\n민지,편집자\n지우,검토자" : "Name,Role\nAlex,Editor\nSam,Reviewer" } } }),
};
