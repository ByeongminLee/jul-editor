export { normalizeBlock } from "./canonical/block.js";
export { normalizeDoc } from "./canonical/doc.js";
export { normalizeInline, normalizeMarks, normalizeCodeContent, admit } from "./canonical/inline.js";
export { canonicalStringify, isText, getProp } from "./canonical/json.js";
export { normalizeProps, TEXT_ALIGN_VALUES, sanitizeBlockProps } from "./canonical/sanitize.js";
export type { TextAlign } from "./canonical/sanitize.js";
