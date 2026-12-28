// Toolbar atoms for table structure commands. Same shape as toolbar.tsx's
// button atoms (asChild/aria, a thin useCommands() wrapper, no editing
// behavior of their own -- every one is a single existing core command call)
// -- kept in their own file/module (not toolbar.tsx) since they're
// table-specific, not part of the baseline toolbar.

import type { ComponentPropsWithoutRef } from "react";
import { forwardRef, useContext } from "react";
import { canMergeCells } from "@jul-editor/core";
import { LabelsContext, useEditorContext } from "../context.js";
import { Slot } from "../slot.js";
import { useCommands, useEditor, useEditorState, useReadOnly } from "../hooks.js";
import { handleClick, handleMouseDown } from "../toolbar.js";
import type { Labels } from "../labels.js";
import { useTableState } from "./use-table-state.js";
import { CELL_BACKGROUND_FILLS, CELL_BACKGROUND_TOKENS } from "./cell-background.js";
import type { CellBackgroundToken } from "./cell-background.js";

const TOOLBAR_ITEM_ATTR = "data-jul-editor-toolbar-item";
const toolbarItemAttrs = { [TOOLBAR_ITEM_ATTR]: "" };

export interface TableButtonProps extends ComponentPropsWithoutRef<"button"> {
  asChild?: boolean;
}

function createTableButton(
  run: (commands: ReturnType<typeof useCommands>) => void,
  labelKey: keyof Labels,
  disabledWhen: (state: ReturnType<typeof useTableState>) => boolean = state => !state.inTable,
  flag?: "headerRow" | "rowNumbers" | "stickyHeader" | "stickyFirstColumn",
) {
  return forwardRef<HTMLButtonElement, TableButtonProps>(function TableButton({ asChild, children, onClick, onMouseDown, disabled, "aria-label": ariaLabel, ...props }, ref) {
    const state = useTableState();
    const readOnly = useReadOnly();
    const commands = useCommands();
    const editor = useEditor();
    const label = useContext(LabelsContext)[labelKey];
    const on = flag && state[flag];
    const Comp = (asChild ? Slot : "button") as "button";
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : "button"}
        aria-label={ariaLabel ?? label}
        aria-pressed={on}
        data-active={on ? "" : undefined}
        disabled={readOnly || (disabled ?? disabledWhen(state))}
        {...toolbarItemAttrs}
        onMouseDown={handleMouseDown(onMouseDown)}
        onClick={handleClick(editor, () => run(commands), onClick)}
        {...props}
      >
        {children ?? label}
      </Comp>
    );
  });
}

export interface InsertTableButtonProps extends TableButtonProps {
  rows?: number;
  cols?: number;
  headerRow?: boolean;
}

/** Unlike every other atom here, InsertTable is never disabled by
 * `useTableState` (it's how you GET into a table in the first place). */
export const InsertTable = /* @__PURE__ */ forwardRef<HTMLButtonElement, InsertTableButtonProps>(function InsertTable(
  { asChild, children, onClick, onMouseDown, disabled, "aria-label": ariaLabel, rows = 3, cols = 3, headerRow, ...props },
  ref,
) {
  const commands = useCommands();
  const editor = useEditor();
  const readOnly = useReadOnly();
  const label = useContext(LabelsContext).tableInsertTable;
  const Comp = (asChild ? Slot : "button") as "button";
  return (
    <Comp
      ref={ref}
      type={asChild ? undefined : "button"}
      disabled={readOnly || disabled}
      aria-label={ariaLabel ?? label}
      {...toolbarItemAttrs}
      onMouseDown={handleMouseDown(onMouseDown)}
      onClick={handleClick(editor, () => commands.insertTable(rows, cols, headerRow !== undefined ? { headerRow } : undefined), onClick)}
      {...props}
    >
      {children ?? label}
    </Comp>
  );
});

export const AddRowBefore = /* @__PURE__ */ createTableButton((c) => c.addRowBefore(), "tableAddRowBefore");
export const AddRowAfter = /* @__PURE__ */ createTableButton((c) => c.addRowAfter(), "tableAddRowAfter");
export const AddColumnBefore = /* @__PURE__ */ createTableButton((c) => c.addColumnBefore(), "tableAddColumnBefore");
export const AddColumnAfter = /* @__PURE__ */ createTableButton((c) => c.addColumnAfter(), "tableAddColumnAfter");
export const DeleteRow = /* @__PURE__ */ createTableButton((c) => c.deleteRow(), "tableDeleteRow");
export const DeleteColumn = /* @__PURE__ */ createTableButton((c) => c.deleteColumn(), "tableDeleteColumn");
export const DeleteTable = /* @__PURE__ */ createTableButton((c) => c.deleteTable(), "tableDeleteTable");

const MergeButton = /* @__PURE__ */ createTableButton(c => c.mergeCells(), "tableMergeCells");

/** Merges a complete rectangle containing at least two cells. */
export const MergeCells = /* @__PURE__ */ forwardRef<HTMLButtonElement, TableButtonProps>(function MergeCells(props, ref) {
  const { registry } = useEditorContext("MergeCells");
  const enabled = useEditorState(({ store, selection }) => !!selection && canMergeCells(store, registry, selection));
  return <MergeButton {...props} ref={ref} disabled={props.disabled || !enabled} />;
});

/** Splits the current (merged) cell back apart; disabled unless it's
 * actually merged (colspan/rowspan > 1). */
export const SplitCell = /* @__PURE__ */ createTableButton((c) => c.splitCell(), "tableSplitCell", (s) => !s.inTable || (s.colspan <= 1 && s.rowspan <= 1));
export const MoveRowUp = /* @__PURE__ */ createTableButton((c) => c.moveRowUp(), "tableMoveRowUp", (s) => !s.inTable || s.row <= 0);
export const MoveRowDown = /* @__PURE__ */ createTableButton((c) => c.moveRowDown(), "tableMoveRowDown", (s) => !s.inTable || s.row + s.rowspan >= s.rows);
export const MoveColumnLeft = /* @__PURE__ */ createTableButton((c) => c.moveColumnLeft(), "tableMoveColumnLeft", (s) => !s.inTable || s.col <= 0);
export const MoveColumnRight = /* @__PURE__ */ createTableButton((c) => c.moveColumnRight(), "tableMoveColumnRight", (s) => !s.inTable || s.col + s.colspan >= s.cols);

export const ToggleHeaderRow = /* @__PURE__ */ createTableButton(c => c.toggleHeaderRow(), "tableHeaderRow", undefined, "headerRow");
export const ToggleRowNumbers = /* @__PURE__ */ createTableButton((c) => c.toggleRowNumbers(), "tableRowNumbers", undefined, "rowNumbers");
export const ToggleStickyHeader = /* @__PURE__ */ createTableButton((c) => c.toggleStickyHeader(), "tableStickyHeader", undefined, "stickyHeader");
export const ToggleStickyFirstColumn = /* @__PURE__ */ createTableButton((c) => c.toggleStickyFirstColumn(), "tableStickyFirstColumn", undefined, "stickyFirstColumn");

const COLOR_LABEL_KEYS: Record<CellBackgroundToken, keyof Labels> = {
  gray: "tableColorGray",
  brown: "tableColorBrown",
  orange: "tableColorOrange",
  yellow: "tableColorYellow",
  green: "tableColorGreen",
  blue: "tableColorBlue",
  purple: "tableColorPurple",
  pink: "tableColorPink",
  red: "tableColorRed",
};

export interface CellBackgroundButtonsProps extends Omit<ComponentPropsWithoutRef<"div">, "children"> {}

/** One toggle button per palette colour plus "no background", in a labelled
 * group. Each button shows its colour name as text (colour is never the only
 * signal), a swatch with the light fill, and aria-pressed for the current
 * cell's colour. Disabled outside a table and in read-only mode. */
export const CellBackgroundButtons = /* @__PURE__ */ forwardRef<HTMLDivElement, CellBackgroundButtonsProps>(function CellBackgroundButtons(props, ref) {
  const state = useTableState();
  const readOnly = useReadOnly();
  const commands = useCommands();
  const editor = useEditor();
  const labels = useContext(LabelsContext);
  const off = !state.inTable || readOnly;
  return (
    <div ref={ref} role="group" aria-label={labels.tableCellBackground} {...props}>
      {CELL_BACKGROUND_TOKENS.map((token: CellBackgroundToken) => {
        const pressed = state.background === token;
        return (
          <button
            key={token}
            type="button"
            disabled={off}
            aria-label={labels[COLOR_LABEL_KEYS[token]]}
            aria-pressed={pressed}
            data-active={pressed ? "" : undefined}
            data-cell-background={token}
            {...toolbarItemAttrs}
            onMouseDown={handleMouseDown()}
            onClick={handleClick(editor, () => commands.setCellBackground(token))}
          >
            <span aria-hidden="true" style={{ display: "inline-block", width: 10, height: 10, marginRight: 4, border: "1px solid currentColor", background: CELL_BACKGROUND_FILLS[token].light }} />
            {labels[COLOR_LABEL_KEYS[token]]}
          </button>
        );
      })}
      <button type="button" disabled={off} aria-label={labels.tableCellBackgroundNone} aria-pressed={state.background === null} data-cell-background="" {...toolbarItemAttrs} onMouseDown={handleMouseDown()} onClick={handleClick(editor, () => commands.setCellBackground(null))}>
        {labels.tableCellBackgroundNone}
      </button>
    </div>
  );
});

