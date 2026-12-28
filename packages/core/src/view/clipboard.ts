// paste + drop: decodeClipboard/fromHTML -> Transaction.pasteFragment,
// plus image-file upload orchestration. Copy/cut live in interaction.ts (they
// reuse its own delete-selection helpers -- see its onCopy/onCut) since they
// don't need any of the NEW decode+insert+upload machinery this module owns.
// The handlers live in clipboard/ (state, uploads, insert, paste, drop); this file wires them.

import { createUploadRegistry } from "./upload.js";
import { createClipboardState } from "./clipboard/state.js";
import { createUploadHandlers } from "./clipboard/uploads.js";
import { createInsertHandlers } from "./clipboard/insert.js";
import { createPasteHandlers } from "./clipboard/paste.js";
import { createDropHandlers } from "./clipboard/drop.js";
import type { ClipboardDeps, ClipboardHandle } from "./clipboard/types.js";

export type { ClipboardDeps, ClipboardHandle } from "./clipboard/types.js";

export function attachClipboard(deps: ClipboardDeps): ClipboardHandle {
  const { root, registry, getState, runDispatch, runDispatchSystem, onUpload, rehostExternalImages, marksRef } = deps;
  const uploadRegistry = createUploadRegistry();
  const state = createClipboardState();
  const uploads = createUploadHandlers({ deps, state, uploadRegistry, getState, runDispatchSystem, onUpload, rehostExternalImages });
  const insert = createInsertHandlers({
    deps,
    registry,
    getState,
    runDispatch,
    onUpload,
    uploadRegistry,
    stageUpload: uploads.stageUpload,
    rehostExternalImagesIn: uploads.rehostExternalImagesIn,
  });
  const paste = createPasteHandlers({ root, registry, getState, runDispatch, marksRef, pasteUrlInterceptors: deps.pasteUrlInterceptors, state, insertFragmentAndUploads: insert.insertFragmentAndUploads });
  const drop = createDropHandlers({ root, registry, runDispatch, insertFragmentAndUploads: insert.insertFragmentAndUploads });

  root.addEventListener("keydown", paste.onKeyDownForPaste as EventListener, true);
  root.addEventListener("keyup", paste.clearShiftPaste);
  root.addEventListener("blur", paste.clearShiftPaste, true);
  root.addEventListener("paste", paste.onPaste as EventListener);
  root.addEventListener("dragover", drop.onDragOver);
  root.addEventListener("drop", drop.onDrop);

  return {
    uploadRegistry,
    retryUpload: uploads.retryUpload,
    insertFiles: insert.insertFiles,
    attachUpload: uploads.attachUpload,
    uploadPending: uploads.uploadPending,
    getPendingUploads: uploads.getPendingUploads,
    destroy() {
      state.destroyed = true;
      uploadRegistry.destroy();
      root.removeEventListener("keydown", paste.onKeyDownForPaste as EventListener, true);
      root.removeEventListener("keyup", paste.clearShiftPaste);
      root.removeEventListener("blur", paste.clearShiftPaste, true);
      root.removeEventListener("paste", paste.onPaste as EventListener);
      root.removeEventListener("dragover", drop.onDragOver);
      root.removeEventListener("drop", drop.onDrop);
    },
  };
}
