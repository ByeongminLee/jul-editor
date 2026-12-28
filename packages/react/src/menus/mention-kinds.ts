// Searches host mention kinds for one query. One request set is live at a
// time: a new query (or filter) aborts the previous set, and the same query
// reuses the in-flight promise (useSuggestion may call items() again on Enter).
import type { MentionItem, MentionKindSpec } from "./types.js";

export interface KindSearch {
  /** `filter` null = all kinds. Failed kinds are listed in `failed`, not thrown. */
  run(kinds: MentionKindSpec[], query: string, filter: string | null): Promise<MentionItem[]>;
  /** Kind ids that failed in the latest settled run. */
  failed: string[];
}

export function createKindSearch(): KindSearch {
  let inflight: { query: string; filter: string | null; key: string; controller: AbortController; promise: Promise<MentionItem[]> } | null = null;
  const search: KindSearch = {
    failed: [],
    run(kinds, query, filter) {
      const key = kinds.map((k) => k.id).join("|");
      if (inflight && inflight.query === query && inflight.filter === filter && inflight.key === key) return inflight.promise;
      inflight?.controller.abort();
      const controller = new AbortController();
      const targets = kinds.filter((k) => filter === null || k.id === filter);
      const promise = Promise.all(
        targets.map(async (kind) => {
          try {
            const results = await kind.search(query, controller.signal);
            return { kind, results, ok: true };
          } catch {
            return { kind, results: [], ok: false };
          }
        }),
      ).then((settled) => {
        // Only the latest request may update the failure list; a stale one resolves to nothing.
        if (controller.signal.aborted || inflight?.promise !== promise) return [];
        inflight = null;
        search.failed = settled.filter((s) => !s.ok).map((s) => s.kind.id);
        return settled.flatMap((s) => s.results.map((r) => ({ id: r.id, label: r.label, kind: s.kind.id })));
      });
      inflight = { query, filter, key, controller, promise };
      return promise;
    },
  };
  return search;
}
