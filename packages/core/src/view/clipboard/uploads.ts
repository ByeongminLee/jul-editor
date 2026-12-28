import type { ClipboardDeps } from "./types.js";
import type { ClipboardState } from "./state.js";
import { performUpload } from "../upload.js";
import type { PendingUploadInfo, UploadRegistry } from "../upload.js";
import type { Block, Doc } from "../../model/types.js";

const EXTERNAL_IMAGE_RE = /^https?:\/\//i;

// Upload orchestration for the clipboard (see clipboard.ts). Factory over the attachClipboard closure.
export interface UploadsCtx extends Pick<ClipboardDeps, "getState" | "runDispatchSystem" | "onUpload" | "rehostExternalImages"> {
  deps: ClipboardDeps;
  state: ClipboardState;
  uploadRegistry: UploadRegistry;
}

export function createUploadHandlers(ctx: UploadsCtx) {
  const { deps, state, uploadRegistry, getState, runDispatchSystem, onUpload, rehostExternalImages } = ctx;
  const { inflight, uploadTypes } = state;

  function beginUpload(blockId: string, file: File): Promise<boolean> {
    const active = inflight.get(blockId);
    if (active) return active.then((result) => uploadRegistry.getFile(blockId) === file && uploadRegistry.get(blockId)?.status === "queued" ? beginUpload(blockId, file) : result);
    if (state.destroyed || getState().store.records.get(blockId)?.type !== uploadTypes.get(blockId)) { uploadRegistry.succeed(blockId); return Promise.resolve(false); }
    if (!onUpload) { uploadRegistry.fail(blockId, "No upload handler configured."); return Promise.resolve(false); }
    const originalSrc = getState().store.records.get(blockId)?.props.src;
    const job = performUpload(uploadRegistry, blockId, file, onUpload, (result) => {
      const current = getState().store.records.get(blockId);
      if (state.destroyed || !current || current.type !== uploadTypes.get(blockId)) throw new Error("The upload target was removed or changed.");
      if (current.props.src !== originalSrc) return; // A URL entered by the user wins over an older upload.
      runDispatchSystem(tx => tx.setProps(blockId, { src: result.src, assetId: result.assetId }));
    }, uploadTypes.get(blockId) === "image" ? "image" : "file").finally(() => inflight.delete(blockId));
    inflight.set(blockId, job);
    return job;
  }

  function stageUpload(blockId: string, file: File): void {
    const record = getState().store.records.get(blockId);
    if (!record) return;
    uploadTypes.set(blockId, record.type);
    uploadRegistry.queue(blockId, file);
    if (deps.uploadMode !== "deferred") void beginUpload(blockId, file);
  }

  function retryUpload(blockId: string): void {
    const file = uploadRegistry.getFile(blockId);
    if (file) void beginUpload(blockId, file);
  }

  function getPendingUploads(): PendingUploadInfo[] {
    return uploadRegistry.pending().filter(item => getState().store.records.get(item.blockId)?.type === uploadTypes.get(item.blockId));
  }

  async function uploadPending(): Promise<{ uploaded: string[]; failed: string[] }> {
    const result = { uploaded: [] as string[], failed: [] as string[] };
    await Promise.all(getPendingUploads().map(async ({blockId, file}) => {
      const ok = await beginUpload(blockId, file);
      if (getState().store.records.has(blockId)) (ok ? result.uploaded : result.failed).push(blockId);
    }));
    // A file inserted while the first batch was in flight must block saving too.
    for (const {blockId} of getPendingUploads()) if (!result.failed.includes(blockId)) result.failed.push(blockId);
    return result;
  }

  /** Stages `file` as the pending upload of a block that is already in the doc (the same
   * pipeline insertFiles and paste use, minus the insertion). */
  function attachUpload(blockId: string, file: File): boolean {
    if (!onUpload && deps.uploadMode !== "deferred") return false;
    if (!getState().store.records.has(blockId)) return false;
    stageUpload(blockId, file);
    return true;
  }

  function rehostExternalImagesIn(fragment: Doc): void {
    if (!rehostExternalImages) return; // keep src by default when no hook is configured
    function walk(blocks: Block[]): void {
      for (const b of blocks) {
        const src = b.props?.src;
        if (b.type === "image" && typeof src === "string" && EXTERNAL_IMAGE_RE.test(src)) {
          const blockId = b.id;
          Promise.resolve().then(() => rehostExternalImages!(src)).then(
            (result) => {
              const current = getState().store.records.get(blockId);
              if (!state.destroyed && current?.props.src === src) runDispatchSystem((tx) => tx.setProps(blockId, { src: result.src, assetId: result.assetId }));
            },
            () => {}, // Rehost failure just leaves the original external src in place
          );
        }
        if (b.children) walk(b.children);
      }
    }
    walk(fragment.blocks);
  }

  return { stageUpload, retryUpload, getPendingUploads, uploadPending, attachUpload, rehostExternalImagesIn };
}
