"use server";

import { actionFail, actionOk, type ActionResult } from "@/lib/action-result";
import { api } from "@/lib/api/client";
import { failFromError } from "@/lib/api/errors";
import { getSessionUser } from "@/lib/server/session";
import {
  UPLOAD_PURPOSES,
  WORKSPACE_PURPOSES,
  maxBytesFor,
  type UploadPurpose,
  type UploadSlot,
  type UploadedMedia,
} from "@/lib/upload/rules";

/**
 * File uploads (backend apps/media, BR-MED-01, BR-MED-02).
 *
 * The browser never talks to the API with the session token: these actions
 * open the upload slot and confirm it server side. Only the raw file goes
 * from the browser straight to `slot.url` (a signed, short-lived address
 * that needs no session). See lib/upload/client.ts for the whole flow.
 */

interface ApiTicket {
  media_id: string;
  upload: { method: "PUT" | "POST"; url: string; headers?: Record<string, string>; expires_at: string };
}

interface ApiMedia {
  id: string;
  purpose: UploadPurpose;
  status: "quarantined" | "ready" | "rejected" | "deleted";
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  renditions: Record<string, string>;
  rejection_code: string | null;
}

interface ApiWorkspaces {
  active_host_account_id: string | null;
  results: { host_account_id: string }[];
}

const SHA256_RE = /^[a-f0-9]{64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toMedia(m: ApiMedia): UploadedMedia {
  return {
    id: m.id,
    purpose: m.purpose,
    status: m.status,
    mimeType: m.mime_type,
    sizeBytes: m.size_bytes,
    width: m.width,
    height: m.height,
    url: m.renditions?.large || m.renditions?.card || "",
    thumbUrl: m.renditions?.thumb || m.renditions?.card || "",
    rejectionCode: m.rejection_code,
  };
}

/** Host account the upload belongs to: the one asked for (if the caller is in it), else the active one. */
async function workspaceFor(requested: string | null | undefined): Promise<string | null> {
  const ws = await api<ApiWorkspaces>("/me/workspaces").catch(() => null);
  if (!ws) return null;
  if (requested && ws.results.some((w) => w.host_account_id === requested)) return requested;
  return ws.active_host_account_id ?? ws.results[0]?.host_account_id ?? null;
}

/** POST /media/uploads: check type and size, get the signed address to send the file to. */
export async function startUploadAction(input: {
  purpose: UploadPurpose;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  hostAccountId?: string | null;
}): Promise<ActionResult<UploadSlot>> {
  const user = await getSessionUser();
  if (!user) return actionFail("UNAUTHENTICATED");
  if (!input || !UPLOAD_PURPOSES.includes(input.purpose)) return actionFail("INVALID_INPUT");
  const size = Number(input.sizeBytes);
  if (!Number.isInteger(size) || size < 1) return actionFail("INVALID_INPUT");
  if (size > maxBytesFor(input.purpose)) {
    return actionFail("FILE_TOO_LARGE", { max: Math.round(maxBytesFor(input.purpose) / (1024 * 1024)) });
  }
  if (typeof input.sha256 !== "string" || !SHA256_RE.test(input.sha256)) return actionFail("INVALID_INPUT");
  const requested = typeof input.hostAccountId === "string" && UUID_RE.test(input.hostAccountId) ? input.hostAccountId : null;

  try {
    const headers: Record<string, string> = {};
    if (WORKSPACE_PURPOSES.includes(input.purpose)) {
      const hostAccountId = await workspaceFor(requested);
      if (hostAccountId) headers["X-Host-Account"] = hostAccountId;
    }
    const ticket = await api<ApiTicket>("/media/uploads", {
      method: "POST",
      headers,
      body: {
        purpose: input.purpose,
        filename: String(input.filename || "file").slice(0, 200),
        mime_type: String(input.mimeType || "").slice(0, 64),
        size_bytes: size,
        sha256: input.sha256,
      },
    });
    return actionOk({
      mediaId: ticket.media_id,
      method: ticket.upload.method,
      url: ticket.upload.url,
      headers: ticket.upload.headers ?? {},
    });
  } catch (error) {
    return failFromError(error, "startUploadAction");
  }
}

/** POST /media/{id}/complete: the checks run (type, virus scan) and the file is compressed and stored. */
const COMPLETE_TIMEOUT_MS = 60_000;

export async function completeUploadAction(mediaId: string): Promise<ActionResult<UploadedMedia>> {
  const user = await getSessionUser();
  if (!user) return actionFail("UNAUTHENTICATED");
  if (typeof mediaId !== "string" || !UUID_RE.test(mediaId)) return actionFail("INVALID_INPUT");
  try {
    // The server scans and compresses the file before answering: a big phone photo can take
    // a while on a small server, so this call waits longer than the usual 15 seconds.
    const media = toMedia(
      await api<ApiMedia>(`/media/${mediaId}/complete`, { method: "POST", timeoutMs: COMPLETE_TIMEOUT_MS }),
    );
    if (media.status !== "ready") return actionFail("UPLOAD_REJECTED");
    return actionOk(media);
  } catch (error) {
    return failFromError(error, "completeUploadAction");
  }
}

/** GET /media/{id}/url: a 5-minute link to one of my private files (documents), audited. */
export async function privateMediaUrlAction(mediaId: string): Promise<ActionResult<{ url: string }>> {
  const user = await getSessionUser();
  if (!user) return actionFail("UNAUTHENTICATED");
  if (typeof mediaId !== "string" || !UUID_RE.test(mediaId)) return actionFail("INVALID_INPUT");
  try {
    const signed = await api<{ url: string }>(`/media/${mediaId}/url`);
    return actionOk({ url: signed.url });
  } catch (error) {
    return failFromError(error, "privateMediaUrlAction");
  }
}
