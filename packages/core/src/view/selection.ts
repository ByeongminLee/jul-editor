// Model Point {blockId, offset} <-> DOM (node, offset), both directions.
// Offsets are UTF-16 code units; a mention counts as exactly 1 unit,
// matching store/store.ts's inlineLength.


export { pointFromDOM, domFromPoint } from "./selection/measure.js";
export { safeVoidSelection, readDOMSelection } from "./selection/read.js";
export type { ReadDOMSelectionOptions } from "./selection/read.js";
export { getCaretRect, getSelectionRect, promoteSelection } from "./selection/rects.js";
export { writeDOMSelection, writeBlockSelectionAttrs } from "./selection/write.js";
