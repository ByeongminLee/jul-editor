import type { PluginViewProps } from "../../view-props.js";

export interface CodeWorkspaceIDETheme {
  background: string;
  sidebar: string;
  panel: string;
  foreground: string;
  muted: string;
  border: string;
  accent: string;
  added: string;
  removed: string;
  keyword: string;
  string: string;
  comment: string;
  number: string;
  type: string;
  function: string;
}

export interface CodeWorkspaceIDEClassNames {
  container?: string;
  tree?: string;
  tabs?: string;
  tab?: string;
  toolbar?: string;
  panel?: string;
  gutter?: string;
  code?: string;
  input?: string;
}

export interface CodeWorkspaceIDEViewProps extends PluginViewProps {
  className?: string | CodeWorkspaceIDEClassNames;
  theme?: Partial<CodeWorkspaceIDETheme>;
  defaultOpenPaths?: string[];
  defaultActivePath?: string;
}
