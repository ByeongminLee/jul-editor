export const DRAG_TYPE = "application/x-jul-editor-workspace-path";
export const TAB_DRAG_TYPE = "application/x-jul-editor-workspace-tab";

export function reorder(paths: string[], from: string, to: string): string[] {
  const index = paths.indexOf(to);
  if (from === to || index < 0 || !paths.includes(from)) return paths;
  const next = paths.filter((path) => path !== from);
  next.splice(index, 0, from);
  return next;
}
