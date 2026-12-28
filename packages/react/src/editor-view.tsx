"use client";

import { blockWrapperAttrs, COLOR_PALETTE, coreBlocks, coreInlines, coreMarks, coreRegistry, createHighlightController, createRegistry, fromDoc, withResolvedMentionLabels, embedIframeSrc, getProp, isText, isVoidBlockSpec, sanitizeImageSource, rowHeightOf, sanitizeUrl, tableLayoutOf } from "@jul-editor/core";
import type { Highlighter, TableLayout } from "@jul-editor/core";
import type { Block, BlockSpec, Doc, InlineSpec, Json, MarkSpec, Registry } from "@jul-editor/core";
import { useEffect, useId, useMemo, useRef } from "react";
import type { ClipboardEvent, ComponentType, CSSProperties, ReactNode } from "react";
import { toHTML, toText } from "@jul-editor/core/serde";
import { LabelsContext, ReadOnlyContext } from "./context.js";
import { renderPlainContent, ViewMentionKindsContext, type ViewMentionKind } from "./inline-content.js";
import { resolveLabels, type Labels, type Locale } from "./labels.js";
import { registerMentionKinds } from "./menus/mention-chip.js";

export interface ViewRendererProps {
  block: Block;
  readOnly: true;
  locale: Locale;
  selected: false;
  updateProps: (patch: Record<string, Json | undefined>) => void;
  /** The rendered body, for a renderer that wraps it. Not given to a `decorated` block's renderer. */
  children?: ReactNode;
  /** True for a `decorated` block: the renderer draws only its chrome, in the same slot beside the
   * body as in the editor, and the view renders the body itself. */
  decoration?: true;
}

export interface EditorViewProps {
  doc: Doc;
  blocks?: BlockSpec[];
  inlines?: InlineSpec[];
  /** Custom marks, the same list as `<Editor marks>`. A mark that is not registered is not rendered. */
  marks?: MarkSpec[];
  /** Resolves mention names like `<Editor.MentionMenu kinds>` does (the same list fits). In the browser only:
   * server output shows the pending text for these kinds, never the stored name. */
  mentionKinds?: ViewMentionKind[];
  renderers?: Record<string, ComponentType<ViewRendererProps>>;
  locale?: Locale;
  /** Override localized view labels. */
  labels?: Partial<Labels>;
  /** Highlight code blocks using the core editor's highlighter. */
  highlighter?: Highlighter;
  className?: string;
  /** Number of the first item when rendering a slice of an ordered list. */
  orderedListStart?: number;
}

const noUpdate = () => {};
const EMBED_SANDBOX = "allow-scripts allow-same-origin allow-presentation allow-popups";

function viewVoid(block: Block, locale: Locale): ReactNode {
  const props = block.props;
  if (block.type === "image") {
    const src = typeof props.src === "string" ? sanitizeImageSource(props.src) : null;
    const alt = typeof props.alt === "string" ? props.alt : "";
    const caption = typeof props.caption === "string" ? props.caption : "";
    const align = props.align === "left" || props.align === "right" ? props.align : "center";
    const width = typeof props.width === "number" && Number.isFinite(props.width) && props.width > 0 ? props.width :
      typeof props.width === "string" && /^\d{1,3}%$/.test(props.width) ? props.width : undefined;
    return <figure data-jul-editor-image data-align={align}>
      <img src={src || undefined} alt={alt} width={width} />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>;
  }
  if (block.type === "embed") {
    const provider = typeof props.provider === "string" ? props.provider : "link";
    const id = typeof props.id === "string" ? props.id : "";
    const url = typeof props.url === "string" ? sanitizeUrl(props.url, "link") : null;
    const title = typeof props.title === "string" ? props.title : "";
    const iframeSrc = embedIframeSrc(provider as Parameters<typeof embedIframeSrc>[0], id);
    return <figure data-jul-editor-embed data-provider={provider}>
      {iframeSrc ? <iframe src={iframeSrc} title={title || provider} sandbox={EMBED_SANDBOX} referrerPolicy="strict-origin-when-cross-origin" loading="lazy" allowFullScreen /> :
        url ? <a href={url} target="_blank" rel="noopener noreferrer">{title || url}</a> : <span>{title}</span>}
    </figure>;
  }
  if (block.type === "attachment") {
    const src = typeof props.src === "string" ? sanitizeUrl(props.src, "image") : null;
    const name = typeof props.name === "string" ? props.name : locale === "ko" ? "첨부파일" : "Attachment";
    return <figure data-jul-editor-attachment>{src ? <a href={src} target="_blank" rel="noopener noreferrer" download>{name}</a> : <span>{name}</span>}</figure>;
  }
  if (block.type === "divider") return <hr />;
  return <figure data-type={block.type} />;
}

/** Copy from the read-only table. The grid layout turns the browser's plain text into one cell per line, so both formats are written here:
 * text/plain has one row per line with tabs between cells, text/html is the table markup. Only the selected cells are copied. */
function copyTableSelection(event: ClipboardEvent<HTMLTableElement>, table: Block, registry: Registry): void {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const common = range.commonAncestorContainer;
  const cell = (common instanceof Element ? common : common.parentElement)?.closest("td,th");
  if (cell && range.toString() !== cell.textContent) return;
  const byId = new Map<string, Block>();
  const index = (b: Block): void => { byId.set(b.id, b); b.children?.forEach(index); };
  index(table);
  const rows: Block[] = [];
  for (const tr of Array.from(event.currentTarget.rows)) {
    const row = byId.get(tr.getAttribute("data-id") ?? "");
    const cells = Array.from(tr.cells).filter((td) => range.intersectsNode(td)).map((td) => byId.get(td.getAttribute("data-id") ?? ""));
    if (row && cells.length > 0) rows.push({ ...row, children: cells.filter((c): c is Block => !!c) });
  }
  if (rows.length === 0) return;
  const subset = withResolvedMentionLabels({ version: 1, blocks: [{ ...table, children: rows }] });
  event.clipboardData.setData("text/plain", toText(subset, { registry }));
  event.clipboardData.setData("text/html", toHTML(subset, { registry }));
  event.preventDefault();
}

function span(value: Json | undefined): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 1 ? Math.min(value, 100) : undefined;
}

/** A table's layout and row positions, for the rows and cells inside it (see tableLayoutOf). */
interface TableRenderCtx {
  layout: TableLayout;
  /** 0-based index of each row among the table's rows (its --jul-row is index + 1). */
  rowIndex: Map<string, number>;
  hasHeader: boolean;
  /** True inside the table's header row (its cells are columnheaders). */
  inHeader?: boolean;
}

function tableRenderCtx(table: Block, registry: Registry): TableRenderCtx {
  return {
    layout: tableLayoutOf(table, registry),
    rowIndex: new Map((table.children ?? []).map((row, i) => [row.id, i])),
    hasHeader: getProp<boolean>(table, "headerRow", registry) !== false,
  };
}

/** Inline content with the editor's own line-height fillers: a `<br>` in an empty block and after a trailing newline. */
function renderContent(content: Block["content"], registry: Registry): ReactNode {
  if (!content?.length) return <br data-jul-editor-placeholder="" />;
  const last = content[content.length - 1]!;
  return <>{renderPlainContent(content, registry)}{isText(last) && last.text.endsWith("\n") && <br />}</>;
}

function renderBlocks(blocks: Block[], depth: number, registry: Registry, renderers: EditorViewProps["renderers"], view: { locale: Locale; prefix: string; labels: Labels }, table?: TableRenderCtx, orderedStart = 1): ReactNode {
  const { locale, prefix, labels } = view;
  let ordered = orderedStart - 1;
  return blocks.map((block, index) => {
    const list = block.type === "orderedListItem" || block.type === "bulletListItem" || block.type === "todoListItem";
    const first = list && blocks[index - 1]?.type !== block.type;
    let owns: string[] | undefined;
    if (first) {
      owns = [];
      for (let i = index + 1; blocks[i]?.type === block.type; i++) owns.push(prefix + blocks[i]!.id);
    }
    ordered = block.type === "orderedListItem" ? ordered + 1 : 0;
    const spec = registry.blocks.get(block.type);
    const isVoid = isVoidBlockSpec(spec) || (!spec && block.content === undefined && !block.children?.length);
    const Renderer = renderers?.[block.type];
    const hasContent = spec?.content === "inline" || spec?.content === "code" || (!spec && block.content !== undefined);
    const hasChildren = (spec && spec.children !== "none") || !!block.children?.length;
    const level = block.type === "heading" ? Math.min(6, Math.max(1, Math.floor(Number(getProp<number>(block, "level", registry)) || 1))) : undefined;
    const HeadingTag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
    const content = hasContent && (block.type === "heading"
      ? <HeadingTag data-jul-editor-content>{renderContent(block.content, registry)}</HeadingTag>
      : <div data-jul-editor-content role={first ? "listitem" : undefined}>
        {block.type === "todoListItem" && <span role="checkbox" aria-readonly="true" aria-checked={block.props.checked === true} aria-label={labels.toolbarTodoList} />}
        {block.type === "codeBlock"
        ? <pre><code>{renderContent(block.content, registry)}</code></pre>
        : renderContent(block.content, registry)}</div>);
    const tctx = block.type === "table" ? tableRenderCtx(block, registry) : undefined;
    const rowIdx = block.type === "tableRow" ? table?.rowIndex.get(block.id) : undefined;
    const placed = block.type === "tableCell" ? table?.layout.placements.get(block.id) : undefined;
    let children: ReactNode;
    if (block.type === "table") {
      // Native table markup (copy to Excel/Word/mail and no-stylesheet pages keep a table). Layout is CSS only (table.css).
      const rows = block.children ?? [];
      const head = tctx?.hasHeader && rows[0] ? rows[0] : undefined;
      children = <table role="table" data-jul-editor-children onCopy={(e) => copyTableSelection(e, block, registry)}>
        {head && <thead role="rowgroup">{renderBlocks([head], depth + 1, registry, renderers, view, { ...tctx!, inHeader: true })}</thead>}
        <tbody role="rowgroup">{renderBlocks(head ? rows.slice(1) : rows, depth + 1, registry, renderers, view, tctx)}</tbody>
      </table>;
    } else if (block.type === "tableRow") {
      children = renderBlocks(block.children ?? [], depth + 1, registry, renderers, view, table);
    } else if (hasChildren) {
      children = <div data-jul-editor-children>{renderBlocks(block.children ?? [], depth + 1, registry, renderers, view)}</div>;
    }
    const body = content || children ? <>{content}{children}</> : undefined;
    const decorated = !!Renderer && !!spec?.decorated && !isVoid;
    const rendered = decorated
      ? <>{content}<div data-jul-editor-decoration=""><Renderer block={block} readOnly locale={locale} selected={false} updateProps={noUpdate} decoration /></div>{children}</>
      : Renderer
      ? <Renderer block={block} readOnly locale={locale} selected={false} updateProps={noUpdate}>{body}</Renderer>
      : isVoid ? viewVoid(block, locale) : body;
    const colspan = block.type === "tableCell" ? span(getProp(block, "colspan", registry)) : undefined;
    const rowspan = block.type === "tableCell" ? span(getProp(block, "rowspan", registry)) : undefined;
    const attrs = {
      ...blockWrapperAttrs(spec, block.props, () => block),
      ...(list && { id: prefix + block.id, role: first ? "list" : "listitem", "aria-owns": owns?.join(" ") || undefined }),
      "data-jul-editor-block": "", "data-id": block.id, "data-type": block.type,
      "data-jul-editor-depth": depth, "data-jul-editor-level": level,
      "data-jul-editor-index": block.type === "orderedListItem" ? ordered : undefined,
      "data-jul-editor-colspan": colspan, "data-jul-editor-rowspan": rowspan,
      "data-jul-editor-empty": hasContent && !block.content?.length ? "" : undefined,
    };
    if (block.type === "tableRow") {
      // Placement by custom properties (table.css lays the cells out as a grid). The header row carries an attribute for the sticky rules.
      const hasHeader = table?.hasHeader ?? true;
      const isHeader = !!table?.inHeader;
      const height = rowHeightOf(block.props);
      const number = rowIdx === undefined || (hasHeader && rowIdx === 0) ? undefined : String(hasHeader ? rowIdx : rowIdx + 1);
      return <tr key={block.id} {...attrs} role="row" data-jul-editor-children="" data-jul-editor-header-row={isHeader ? "" : undefined} data-jul-editor-row-number={number} style={{ "--jul-row": String((rowIdx ?? 0) + 1), "--jul-row-height": height === undefined ? undefined : `${height}px` } as CSSProperties}>{rendered}</tr>;
    }
    if (block.type === "tableCell") {
      const bg = getProp<string>(block, "backgroundColor", registry);
      const token = typeof bg === "string" && bg !== "default" && (COLOR_PALETTE as readonly string[]).includes(bg) ? bg : undefined;
      const style = { "--jul-col": String((placed?.col ?? 0) + 1), "--jul-colspan": String(placed?.colspan ?? 1), "--jul-rowspan": String(placed?.rowspan ?? 1) } as CSSProperties;
      if (table?.inHeader) return <th key={block.id} {...attrs} role="columnheader" scope="col" colSpan={colspan} rowSpan={rowspan} data-jul-editor-block-bg={token} data-jul-editor-first-column={placed?.col === 0 ? "" : undefined} style={style}>{rendered}</th>;
      return <td key={block.id} {...attrs} role="cell" colSpan={colspan} rowSpan={rowspan} data-jul-editor-block-bg={token} data-jul-editor-first-column={placed?.col === 0 ? "" : undefined} style={style}>{rendered}</td>;
    }
    const tableAttrs = tctx ? {
      "data-jul-editor-row-numbers": getProp<boolean>(block, "rowNumbers", registry) === true ? "" : undefined,
      "data-jul-editor-sticky-header": getProp<boolean>(block, "stickyHeader", registry) === true ? "" : undefined,
      "data-jul-editor-sticky-first-column": getProp<boolean>(block, "stickyFirstColumn", registry) === true ? "" : undefined,
    } : undefined;
    return <div key={block.id} {...attrs} {...tableAttrs} style={tctx ? { "--jul-tracks": tctx.layout.tracks } as CSSProperties : undefined}>
      {isVoid ? <div data-jul-editor-void="">{rendered}</div> : rendered}
    </div>;
  });
}

/** Read-only saved-document renderer; no editor instance required. */
export function EditorView({ doc, blocks, inlines, marks, mentionKinds, renderers, locale = "en", labels: overrides, highlighter, className, orderedListStart }: EditorViewProps): ReactNode {
  const prefix = useId();
  const root = useRef<HTMLDivElement>(null);
  const registry = useMemo(() => blocks?.length || inlines?.length || marks?.length
    ? createRegistry({ blocks: [...coreBlocks, ...(blocks ?? [])], inlines: [...coreInlines, ...(inlines ?? [])], marks: [...coreMarks, ...(marks ?? [])] })
    : coreRegistry, [blocks, inlines, marks]);
  useEffect(() => {
    if (!highlighter || !root.current) return;
    const state = { store: fromDoc(doc, registry), selection: null };
    const controller = createHighlightController({ root: root.current, registry, getState: () => state, isComposing: () => false });
    controller.setHighlighter(highlighter);
    return () => controller.destroy();
  }, [doc, registry, highlighter]);
  const labels = useMemo(() => resolveLabels(locale, overrides), [locale, overrides]);
  // Registered during render, before the first mention reads its text, so no stored name shows. Never on a server (see MentionRun).
  const registeredKinds = useRef<ViewMentionKind[] | undefined>(undefined);
  if (typeof document !== "undefined" && registeredKinds.current !== mentionKinds) {
    registeredKinds.current = mentionKinds;
    registerMentionKinds(mentionKinds);
  }
  return <LabelsContext.Provider value={labels}>
    <ReadOnlyContext.Provider value={true}>
      <ViewMentionKindsContext.Provider value={mentionKinds}>
        <div ref={root} data-jul-editor-view="" className={className}>{renderBlocks(doc.blocks, 0, registry, renderers, { locale, prefix, labels }, undefined, orderedListStart)}</div>
      </ViewMentionKindsContext.Provider>
    </ReadOnlyContext.Provider>
  </LabelsContext.Provider>;
}
