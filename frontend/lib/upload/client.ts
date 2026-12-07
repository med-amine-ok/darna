"use client";

import { useCallback, useRef, useState } from "react";
import { completeUploadAction, startUploadAction } from "@/app/actions/media";
import { actionFail, type ActionResult } from "@/lib/action-result";
import { checkFile, maxBytesFor, mimeOf, sniffMime, type UploadPurpose, type UploadedMedia } from "./rules";

/**
 * Upload one file (BR-MED-01, BR-MED-02):
 *
 * 1. quick checks here (real type read from the first bytes, size);
 * 2. SHA-256 of the file, so the server can tell it arrived intact;
 * 3. startUploadAction opens a slot (server side, with the session);
 * 4. the browser sends the raw file to the signed slot address, with progress;
 * 5. completeUploadAction runs the checks: virus scan, real type, then the
 *    backend compresses the file (pictures to WebP, PDFs recompressed) and
 *    stores only the small version (Cloudinary in production).
 *
 * Returns the stored file (`url` is the public address of a picture; private
 * documents have none and are referenced by `id`).
 */
export async function uploadFile(
  file: File,
  purpose: UploadPurpose,
  options: { hostAccountId?: string | null; onProgress?: (percent: number) => void; signal?: AbortSignal } = {}
): Promise<ActionResult<UploadedMedia>> {
  // Read the file ONCE. On phones a file picked from Google Drive, iCloud, WhatsApp or
  // Downloads can often be read only one time, and its announced size can be wrong:
  // reading it again (hash, type, sending) failed with "The file could not be sent".
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return actionFail("FILE_UNREADABLE");
  }
  if (bytes.byteLength === 0) return actionFail("FILE_UNREADABLE");
  // The content decides the type: phones often send a wrong or empty label.
  const mimeType = sniffMime(bytes.subarray(0, 4096)) ?? mimeOf(file);
  const size = bytes.byteLength;
  const problem = checkFile({ name: file.name, type: mimeType, size }, purpose);
  if (problem === "FILE_TOO_LARGE") {
    return actionFail("FILE_TOO_LARGE", { max: Math.round(maxBytesFor(purpose) / (1024 * 1024)) });
  }
  if (problem) return actionFail(problem);

  let sha256: string;
  try {
    sha256 = await sha256Hex(bytes);
  } catch (error) {
    console.error("[upload] could not compute the file check value", error);
    return actionFail("UPLOAD_SEND_FAILED", { step: "hash" });
  }
  const slot = await startUploadAction({
    purpose,
    filename: file.name || "file",
    mimeType,
    sizeBytes: size,
    sha256,
    hostAccountId: options.hostAccountId ?? null,
  });
  if (!slot.ok) return slot;

  options.onProgress?.(0);
  const body = new Blob([bytes as BlobPart], { type: mimeType });
  const status = await sendBytes(slot.data.url, slot.data.method, body, slot.data.headers, options);
  if (status < 200 || status >= 300) {
    // The step and answer are shown in the message, so a failure on a phone can be diagnosed:
    // 0 = the request never got an answer (network, blocked), 403 = expired link, 413 = size.
    console.error("[upload] sending failed", { status, size, mimeType });
    return actionFail("UPLOAD_SEND_FAILED", { step: `send ${status}` });
  }
  options.onProgress?.(100);
  return completeUploadAction(slot.data.mediaId);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** PUT the file to the signed address and answer the HTTP status (0: no answer, -1: cancelled). XMLHttpRequest because fetch reports no upload progress. */
function sendBytes(
  url: string,
  method: "PUT" | "POST",
  file: Blob,
  headers: Record<string, string>,
  options: { onProgress?: (percent: number) => void; signal?: AbortSignal }
): Promise<number> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)));
    };
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => resolve(0);
    xhr.ontimeout = () => resolve(0);
    xhr.onabort = () => resolve(-1);
    options.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

/** State of one upload in a component: `busy`, `progress` (0 to 100) and the last error. */
export function useUpload(purpose: UploadPurpose) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<Extract<ActionResult<UploadedMedia>, { ok: false }> | null>(null);
  const controller = useRef<AbortController | null>(null);

  /** Upload one file; the result says what went wrong (also kept in `error`). */
  const upload = useCallback(
    async (file: File, hostAccountId?: string | null): Promise<ActionResult<UploadedMedia>> => {
      controller.current?.abort();
      controller.current = new AbortController();
      setBusy(true);
      setError(null);
      setProgress(0);
      try {
        const result = await uploadFile(file, purpose, {
          hostAccountId,
          onProgress: setProgress,
          signal: controller.current.signal,
        });
        if (!result.ok) setError(result);
        return result;
      } finally {
        setBusy(false);
      }
    },
    [purpose]
  );

  const cancel = useCallback(() => controller.current?.abort(), []);
  return { upload, cancel, busy, progress, error, clearError: () => setError(null) };
}

/**
 * Photo galleries (listing wizard, trip creation, photo manager): uploads
 * picked files one after another and remembers which upload is behind each
 * public address, so saving can attach the uploads by id (`mediaIdsFor`).
 */
export function useGalleryUploads(purpose: UploadPurpose = "listing_photo") {
  const mediaByUrl = useRef<Record<string, string>>({});
  const [state, setState] = useState<{ index: number; total: number; progress: number } | null>(null);

  const addFiles = useCallback(
    async (
      files: File[],
      onAdded: (media: UploadedMedia) => void,
      hostAccountId?: string | null
    ): Promise<Extract<ActionResult<UploadedMedia>, { ok: false }>[]> => {
      const failures: Extract<ActionResult<UploadedMedia>, { ok: false }>[] = [];
      for (let i = 0; i < files.length; i++) {
        setState({ index: i + 1, total: files.length, progress: 0 });
        const result = await uploadFile(files[i], purpose, {
          hostAccountId,
          onProgress: (progress) => setState((s) => (s ? { ...s, progress } : s)),
        });
        if (result.ok && result.data.url) {
          mediaByUrl.current[result.data.url] = result.data.id;
          onAdded(result.data);
        } else if (!result.ok) {
          failures.push(result);
        }
      }
      setState(null);
      return failures;
    },
    [purpose]
  );

  /** `{url: media_id}` for the gallery entries that are uploads (links and library photos have none). */
  const mediaIdsFor = useCallback((urls: string[]): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const url of urls) if (mediaByUrl.current[url]) out[url] = mediaByUrl.current[url];
    return out;
  }, []);

  return { addFiles, mediaIdsFor, state };
}
