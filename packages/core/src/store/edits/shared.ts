import type { Block } from "../../model/types.js";

/** Props the freshly created half of a split starts with: the source
 * block's own props minus per-item STATE that must never be duplicated onto
 * a new item -- a checked to-do splits into a checked one and a fresh,
 * UNchecked one (Notion/Docs/GitHub task lists alike). */
export function splitProps(props: Block["props"]): Block["props"] {
  if (!props || !("checked" in props)) return props;
  const { checked: _checked, ...rest } = props;
  return rest;
}
