import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import type { DropTarget } from "./drop-target.js";

export interface DragState {
  mode: "pointer" | "keyboard";
  /** Doc-order ids being moved together (a multi-block selection drags as a
   * set, "in order"). */
  ids: string[];
  /** Only ever set in pointer mode (a live preview before the drop commits);
   * keyboard mode commits each arrow step immediately instead, same as core's
   * own Mod+Shift+Arrow. */
  dropTarget: DropTarget | null;
  /** Keyboard mode only: how many arrow-step moves have committed so far in
   * this pick-up -- Escape undoes exactly this many. */
  steps: number;
}

export interface DragHandleProps {
  tabIndex: 0;
  role: "button";
  "aria-roledescription": string;
  "aria-pressed": boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void;
  /** Spread it onto the handle element. A handle rendered conditionally (on `blockId`/`rect`) can be unmounted and re-created
   * by the re-render a keyboard move causes; the replacement takes focus back so Space/Arrow keep driving the move. */
  ref: (el: HTMLElement | null) => void;
  /** Focusing the handle must not clear a block selection (core clears it when focus leaves the editor). */
  "data-jul-editor-keep-selection": "";
  /** Marks the handle as editor UI, so the hook treats a pointerdown / hover on it as "still in the
   * editor" even when the handle is rendered outside the `<Editor.Content>` parent container. */
  "data-jul-editor-drag-handle": "";
}

export interface DragIndicatorRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface UseDragHandleResult {
  /** The block the handle is currently attached to: hovered, or (while
   * dragging) the first of the moving set. Null when nothing is hovered. */
  blockId: string | null;
  rect: DOMRect | null;
  dragging: boolean;
  dropTarget: DropTarget | null;
  dropIndicatorRect: DragIndicatorRect | null;
  /** ARIA live-region text -- render it into a `role="status"`/
   * `aria-live="polite"` element (this hook has no markup of its own). */
  announcement: string;
  getHandleProps(): DragHandleProps;
}
