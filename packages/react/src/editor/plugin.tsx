import type { BlockSpec, Editor as CoreEditor, InlineSpec, MarkSpec } from "@jul-editor/core";
import type { ComponentType } from "react";
import type { VoidRendererProps } from "../context.js";
import type { SlashItem } from "../menus/slash-items.js";
import type { BlockMenuPluginItem, TurnIntoPluginItem } from "../plugin-menu.js";

type CorePlugin = Parameters<CoreEditor["use"]>[0];

export interface EditorPluginProps extends CorePlugin {
  blocks?: BlockSpec[];
  inlines?: InlineSpec[];
  marks?: MarkSpec[];
  renderers?: Record<string, ComponentType<VoidRendererProps>>;
  /** `id` defaults to `type`, so @jul-editor/plugins' pluginSlashItems fit directly. */
  slashItems?: Array<SlashItem | Omit<SlashItem, "id">>;
  /** Extra entries for the Turn-into list (`useTurnInto` / `<Editor.TurnInto>`), after the built-ins. */
  turnIntoItems?: TurnIntoPluginItem[];
  /** Extra entries for the block (drag handle) menu (`useBlockActions().menuItems`). */
  blockMenuItems?: BlockMenuPluginItem[];
}

/** Declarative extension point. Place as a direct child of <Editor>. */
export function EditorPlugin(_props: EditorPluginProps): null {
  return null;
}
