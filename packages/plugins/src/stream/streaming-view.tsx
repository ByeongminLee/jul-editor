"use client";

import { EditorView } from "@jul-editor/react";
import type { Block, Doc } from "@jul-editor/core";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { StreamingDoc, withStreamIds } from "./streaming-doc.js";
import type { Snapshot } from "./streaming-doc.js";

// Fade-in for blocks that arrive after the first render. Reduced motion turns the fade off.
export const STREAM_CSS = `[data-jul-editor-stream-new] {
  animation: jul-editor-stream-fade 160ms ease-out both;
}
@keyframes jul-editor-stream-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  [data-jul-editor-stream-new] { animation: none; }
}`;

export interface StreamingMarkdownViewProps {
  /** Full text so far. Growth is parsed incrementally; a non-prefix change restarts the parse. */
  text?: string;
  /** Chunks to render as they arrive. Takes precedence over `text`. */
  source?: AsyncIterable<string> | ReadableStream<string>;
  /** Called once with the complete Doc when `source` ends. */
  onDone?: (doc: Doc) => void;
  /** Receives a source read error; the view keeps the last successful snapshot. */
  onError?: (error: unknown) => void;
  /** In `text` mode, true once the text is complete: the view then shows the finished parse, not the repaired tail. */
  done?: boolean;
  /** Marks blocks added after the first render with data-jul-editor-stream-new. */
  fade?: boolean;
  className?: string;
}

const EMPTY: Snapshot = { blocks: [], stableCount: 0, version: 0 };

interface Feed {
  next(): Promise<IteratorResult<string>>;
  /** Stops consumption at once, even while a read is pending, and tells the source it is no longer needed. */
  stop(): void;
}

function openFeed(source: AsyncIterable<string> | ReadableStream<string>): Feed {
  if ("getReader" in source) {
    const reader = source.getReader();
    let released = false;
    function release(): void {
      if (released) return;
      released = true;
      reader.releaseLock();
    }
    return {
      next: async () => {
        try {
          const { done, value } = await reader.read();
          if (!done) return { done: false, value };
          release();
          return { done: true, value: undefined };
        } catch (error) {
          release();
          throw error;
        }
      },
      stop: () => {
        if (released) return;
        reader.cancel().catch(() => {});
        release();
      },
    };
  }
  const iterator = source[Symbol.asyncIterator]();
  return {
    next: () => iterator.next(),
    stop: () => {
      Promise.resolve(iterator.return?.()).catch(() => {});
    },
  };
}

/** Snapshot of a finished parse: every block is final, so there is no tail. Ids match the streamed blocks. */
function finishedSnapshot(blocks: Block[]): Snapshot {
  return { blocks: withStreamIds(blocks), stableCount: blocks.length, version: 0 };
}

// Memoized per block: a stable block keeps its object and is not re-rendered when the tail grows.
const StreamBlock = memo(function StreamBlock({ block, fresh, orderedStart }: { block: Block; fresh: boolean; orderedStart: number }): ReactNode {
  return (
    <div data-jul-editor-stream-block data-jul-editor-stream-new={fresh ? "" : undefined}>
      <EditorView orderedListStart={orderedStart} doc={{ version: 1, blocks: [block] }} />
    </div>
  );
});

export function StreamingMarkdownView({ text = "", source, onDone, onError, done = false, fade = false, className }: StreamingMarkdownViewProps): ReactNode {
  const textStream = useRef<StreamingDoc | null>(null);
  const fedText = useRef("");
  const textSnapshot = useRef<Snapshot | null>(null);
  const [sourced, setSourced] = useState<Snapshot>(EMPTY);
  const callbacks = useRef({ onDone, onError });
  const prevCount = useRef<number | null>(null);

  // Idempotent: a repeated call with the same text returns the snapshot already computed.
  const fromText = useMemo(() => {
    if (source) return EMPTY;
    const stream = (textStream.current ??= new StreamingDoc());
    if (!text.startsWith(fedText.current)) {
      stream.reset();
      fedText.current = "";
      textSnapshot.current = null;
    }
    if (text !== fedText.current) {
      textSnapshot.current = stream.append(text.slice(fedText.current.length));
      fedText.current = text;
    }
    if (done) return finishedSnapshot(stream.finish().blocks);
    return textSnapshot.current ?? EMPTY;
  }, [text, source, done]);

  useEffect(() => {
    callbacks.current = { onDone, onError };
  });

  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    const stream = new StreamingDoc();
    let feed: Feed | undefined;
    setSourced(EMPTY);
    (async () => {
      // StrictMode replays setup before microtasks run. Only the live subscription opens the source.
      await Promise.resolve();
      if (cancelled) return;
      try {
        feed = openFeed(source);
        for (;;) {
          const next = await feed.next();
          if (next.done || cancelled) break;
          setSourced(stream.append(next.value));
        }
      } catch (error) {
        if (!cancelled) callbacks.current.onError?.(error);
        return;
      }
      if (cancelled) return;
      const doc = stream.finish();
      setSourced(finishedSnapshot(doc.blocks));
      callbacks.current.onDone?.(doc);
    })();
    return () => {
      cancelled = true;
      feed?.stop();
    };
  }, [source]);

  const snapshot = source ? sourced : fromText;
  // Blocks at or after this index were added by a later update. The first render sets the base.
  const base = prevCount.current ?? snapshot.blocks.length;
  useEffect(() => {
    prevCount.current = snapshot.blocks.length;
  });

  let ordered = 0;
  return (
    <div data-jul-editor-stream-view className={className}>
      {snapshot.blocks.map((block, index) => {
        ordered = block.type === "orderedListItem" ? ordered + 1 : 0;
        return <StreamBlock key={block.id} block={block} fresh={fade && index >= base} orderedStart={ordered || 1} />;
      })}
    </div>
  );
}
