import type { BlockSpec, Doc, InlineSpec, MarkSpec, Registry } from "@jul-editor/core";
import { coreBlocks, coreInlines, coreMarks, coreRegistry, createRegistry, isVoidBlockSpec, newId } from "@jul-editor/core";
import type { ComponentType } from "react";
import type { VoidRendererProps } from "../context.js";

export function emptyDoc(): Doc {
  return { version: 1, blocks: [{ id: newId(), type: "paragraph", props: {}, content: [] }] };
}

export function buildRegistry(
  blocks: BlockSpec[] | undefined,
  inlines: InlineSpec[] | undefined,
  marks: MarkSpec[] | undefined,
  renderers: Record<string, ComponentType<VoidRendererProps>> | undefined,
): Registry {
  if (!blocks && !inlines && !marks && !renderers) return coreRegistry;
  // A block spec with its own editable content/children that ALSO has a
  // `renderers[type]` registered gets the "decorated" container slot
  // (view/decorations.ts) automatically -- the app shouldn't have to also
  // remember to set `decorated: true` on its own BlockSpec just because it
  // passed a renderer for it. A void block never needs this (it already gets
  // its own full-block renderer container).
  // P2: this must also cover a CORE block type (e.g. `codeBlock`) that gets a
  // `renderers[type]` with no custom `blocks` prop at all -- decorate() runs
  // over `coreBlocks` itself, not just the caller's own custom `blocks`, so
  // `<Editor renderers={{codeBlock: ...}}>` alone is enough (matching this
  // function's own doc comment above: "the app shouldn't have to also
  // remember..." applies equally to a built-in type, not only a custom one).
  const decorate = (b: BlockSpec): BlockSpec => (!b.decorated && renderers?.[b.type] && !isVoidBlockSpec(b) ? { ...b, decorated: true } : b);
  const decoratedBlocks = (blocks ?? []).map(decorate);
  return createRegistry({
    blocks: [...coreBlocks.map(decorate), ...decoratedBlocks],
    inlines: [...coreInlines, ...(inlines ?? [])],
    marks: [...coreMarks, ...(marks ?? [])],
  });
}
