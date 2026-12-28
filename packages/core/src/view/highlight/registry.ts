// Document-scoped Highlight registry for the CSS Custom Highlight API.
// Split out of view/highlight.ts (highlight.ts imports from here).

// TypeScript's bundled lib.dom.d.ts (as of 5.9) only models `Highlight` as a
// read-only `{priority, type, forEach}` bag and `HighlightRegistry` as a bare
// `{forEach}` -- neither exposes the real spec's Set-like (`add`/`delete`)
// and Map-like (`set`/`get`/`delete`) members `CSS.highlights.set(name, h)`/
// `h.add(range)` actually have at runtime. Rather than risk a global
// `declare global` augmentation colliding with another package's own lib
// typings, these two narrow local shapes are cast to at the call sites
// that need them.
interface HighlightSet {
  add(range: Range): void;
  delete(range: Range): boolean;
}
interface HighlightRegistryMap {
  set(name: string, highlight: Highlight): void;
  get(name: string): Highlight | undefined;
}

export function highlightApiSupported(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.highlights !== "undefined" && typeof Highlight !== "undefined";
}

// --- Document-scoped Highlight registry -----------------------------------
// `CSS.highlights` is global per-Document, not per-element -- several
// createView/createEditor instances on the same page (or several codeBlocks
// in one editor) must contribute Ranges to the SAME `Highlight` object per
// token name without one instance's update ever deleting another's Ranges.
// `contributions` tracks exactly which Range objects each (editor-instance,
// block-id) key has added, so `setContribution` can remove precisely those
// (and only those) before adding the replacement set.
interface DocRegistry {
  highlights: Map<string, Highlight>;
  contributions: Map<string, ReadonlyMap<string, Range[]>>;
}
const registries = new WeakMap<Document, DocRegistry>();
const emptyContribution: ReadonlyMap<string, Range[]> = new Map();

function getRegistry(doc: Document): DocRegistry {
  let reg = registries.get(doc);
  if (!reg) {
    reg = { highlights: new Map(), contributions: new Map() };
    registries.set(doc, reg);
  }
  return reg;
}

function highlightFor(reg: DocRegistry, token: string): Highlight {
  let h = reg.highlights.get(token);
  if (!h) {
    h = new Highlight();
    reg.highlights.set(token, h);
    (CSS.highlights as unknown as HighlightRegistryMap).set(`jul-editor-${token}`, h);
  }
  return h;
}

export function setContribution(doc: Document, key: string, next: ReadonlyMap<string, Range[]>): void {
  const reg = next.size > 0 ? getRegistry(doc) : registries.get(doc);
  if (!reg) return;
  const prev = reg.contributions.get(key);
  if (prev) {
    for (const [token, ranges] of prev) {
      const h = reg.highlights.get(token);
      if (!h) continue;
      const set = h as unknown as HighlightSet;
      for (const r of ranges) set.delete(r);
    }
  }
  for (const [token, ranges] of next) {
    const h = highlightFor(reg, token) as unknown as HighlightSet;
    for (const r of ranges) h.add(r);
  }
  if (next.size > 0) reg.contributions.set(key, next);
  else reg.contributions.delete(key);
}

export function clearContribution(doc: Document, key: string): void {
  setContribution(doc, key, emptyContribution);
}

export function clearAllForInstance(doc: Document, instanceKey: string): void {
  const reg = registries.get(doc);
  if (!reg) return;
  const prefix = `${instanceKey}:`;
  for (const key of Array.from(reg.contributions.keys())) {
    if (key.startsWith(prefix)) clearContribution(doc, key);
  }
}
