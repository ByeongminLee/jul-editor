// Host-resolved mention display. Framework-free and module-level: a host
// registers one resolver per mention kind (its `renderChip`), and every editor
// on the page shows the resolved state. The stored label is shown only for a
// kind without a resolver. A resolver that is pending or failed shows a
// neutral text, so a private title never appears from the document alone.
//
// Lookups are cached per kind+id: a page with 200 mentions of 20 targets makes
// 20 calls. `invalidateMentions` drops cached answers (after the host learns of
// a change), then re-resolves them on the next display.
//
// ponytail: module-level state, so all editors on a page share one resolver per kind.
// Per-editor resolvers would need a view option threaded through displayMention.

import type { Block, Doc, MentionInline } from "../model/types.js";

export type MentionDisplayState = { status: "ok"; label: string } | { status: "noAccess" } | { status: "deleted" };
export interface MentionTarget {
  kind: string;
  id: string;
  label: string;
}
export type MentionResolver = (target: MentionTarget) => MentionDisplayState | Promise<MentionDisplayState>;
export interface MentionDisplayTexts {
  /** Shown while a lookup is pending or failed. */
  pending: string;
  noAccess: string;
  deleted: string;
}
export type MentionDisplayListener = (kind?: string, id?: string) => void;

const resolvers = new Map<string, MentionResolver>();
const settled = new Map<string, MentionDisplayState | { status: "error" }>();
const pending = new Map<string, object>();
const listeners = new Set<MentionDisplayListener>();
let texts: MentionDisplayTexts = { pending: "…", noAccess: "No access", deleted: "Deleted" };

const keyOf = (kind: string, id: string) => `${kind}\u0000${id}`;

export function setMentionDisplayTexts(next: Partial<MentionDisplayTexts>): void {
  texts = { ...texts, ...next };
}

export function getMentionDisplayTexts(): MentionDisplayTexts {
  return texts;
}

/** Changing or removing a resolver invalidates its answers immediately. */
export function registerMentionResolver(kind: string, resolve?: MentionResolver): void {
  if (resolvers.get(kind) === resolve) return;
  clearAnswers(kind);
  if (resolve) resolvers.set(kind, resolve);
  else resolvers.delete(kind);
  queueMicrotask(() => notify(kind)); // deferred: registration may run during a React render
}

/** How a mention currently shows: `stored` (no resolver, shows its label), `pending` (lookup running or failed), or the resolved state. */
export function mentionDisplayStatus(kind: string, id: string): "stored" | "pending" | "ok" | "noAccess" | "deleted" {
  if (!resolvers.has(kind)) return "stored";
  const state = settled.get(keyOf(kind, id));
  if (!state || state.status === "error") return "pending";
  return state.status;
}

export function hasMentionResolver(kind: string): boolean {
  return resolvers.has(kind);
}

export function onMentionDisplayChange(listener: MentionDisplayListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(kind?: string, id?: string): void {
  for (const l of [...listeners]) l(kind, id);
}

/** Drops cached answers for a kind (and id), or all of them, and tells every editor to redraw. */
export function invalidateMentions(kind?: string, id?: string): void {
  clearAnswers(kind, id);
  notify(kind, id);
}

function clearAnswers(kind?: string, id?: string): void {
  for (const key of [...settled.keys(), ...pending.keys()]) {
    const [k, i] = key.split("\u0000") as [string, string];
    if ((kind === undefined || k === kind) && (id === undefined || i === id)) {
      settled.delete(key);
      pending.delete(key);
    }
  }
}

function request(kind: string, id: string, label: string): void {
  const key = keyOf(kind, id);
  const resolve = resolvers.get(kind);
  if (!resolve || settled.has(key) || pending.has(key)) return;
  const token = {};
  pending.set(key, token);
  const land = (state: MentionDisplayState | { status: "error" }) => {
    if (pending.get(key) !== token) return; // invalidated while in flight
    pending.delete(key);
    settled.set(key, state);
    notify(kind, id);
  };
  Promise.resolve()
    .then(() => pending.get(key) === token ? resolve({ kind, id, label }) : undefined)
    .then((state) => { if (state) land(state); }, () => land({ status: "error" }));
}

/** The text a mention shows right now (the DOM text, and what copy reads). */
export function mentionResolvedLabel(kind: string, id: string, label: string): string {
  if (!resolvers.has(kind)) return label;
  request(kind, id, label);
  const state = settled.get(keyOf(kind, id));
  if (state?.status === "ok") return state.label;
  if (state?.status === "noAccess") return texts.noAccess;
  if (state?.status === "deleted") return texts.deleted;
  return texts.pending;
}

/** A copy of the doc carrying what the reader sees: a host-resolved mention's current label, or the neutral
 * text when the reader has no access, so a private title never leaves through copy. */
export function withResolvedMentionLabels(doc: Doc): Doc {
  const visit = (block: Block): Block => ({
    ...block,
    ...(block.content && { content: block.content.map((inline) => {
      if (inline.type !== "mention") return inline;
      const { attrs } = inline as MentionInline;
      return { ...inline, attrs: { ...attrs, label: mentionResolvedLabel(attrs.kind, attrs.id, attrs.label) } };
    }) }),
    ...(block.children && { children: block.children.map(visit) }),
  });
  return { ...doc, blocks: doc.blocks.map(visit) };
}

/** Visible text of a mention: "#label" for tags, the resolved label otherwise. */
export function mentionShownText(kind: string, id: string, label: string): string {
  const text = mentionResolvedLabel(kind, id, label);
  const state = settled.get(keyOf(kind, id));
  const neutral = resolvers.has(kind) && state?.status !== "ok";
  if (neutral) return text;
  return kind === "tag" ? `#${text}` : text;
}
