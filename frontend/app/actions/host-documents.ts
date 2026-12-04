"use server";

import { revalidatePath } from "next/cache";
import { ActionResult, actionFail } from "@/lib/action-result";
import { getSessionUser } from "@/lib/server/session";
import { api } from "@/lib/api/client";
import { apiAction } from "@/lib/api/errors";

/** A verification document of the active host account (GET /host/documents). */
export interface HostDocumentItem {
  id: string;
  docType: string;
  /** The uploaded private file, or null for older documents sent as a link. */
  mediaId: string | null;
  status: "pending" | "approved" | "rejected";
  rejectionReason: string;
  createdAt: string;
}

interface ApiHostDocument {
  id: string;
  doc_type: string;
  media_id: string | null;
  file_url: string;
  status: "pending" | "approved" | "rejected";
  rejection_reason: string;
  created_at: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOC_TYPE_RE = /^[a-z_]{2,40}$/;

function toItem(d: ApiHostDocument): HostDocumentItem {
  return {
    id: d.id,
    docType: d.doc_type,
    mediaId: d.media_id ?? null,
    status: d.status,
    rejectionReason: d.rejection_reason ?? "",
    createdAt: d.created_at,
  };
}

/** Documents of the active host account, newest first. */
export async function listHostDocumentsAction(): Promise<ActionResult<HostDocumentItem[]>> {
  if (!(await getSessionUser())) return actionFail("UNAUTHENTICATED");
  return apiAction("listHostDocumentsAction", async () => {
    const res = await api<{ results: ApiHostDocument[] }>("/host/documents");
    return (res.results ?? []).map(toItem);
  });
}

/**
 * Attach an uploaded file (purpose "document") as a verification document
 * (POST /host/documents, needs org.edit). It waits for review as pending.
 */
export async function addHostDocumentAction(docType: string, mediaId: string): Promise<ActionResult<HostDocumentItem>> {
  if (!(await getSessionUser())) return actionFail("UNAUTHENTICATED");
  if (typeof docType !== "string" || !DOC_TYPE_RE.test(docType)) return actionFail("INVALID_INPUT");
  if (typeof mediaId !== "string" || !UUID_RE.test(mediaId)) return actionFail("INVALID_INPUT");
  return apiAction("addHostDocumentAction", async () => {
    const doc = await api<ApiHostDocument>("/host/documents", { method: "POST", body: { doc_type: docType, media_id: mediaId } });
    revalidatePath("/", "layout");
    return toItem(doc);
  });
}

/** Withdraw a pending or rejected document (DELETE /host/documents/{id}); its file is deleted too. */
export async function withdrawHostDocumentAction(id: string): Promise<ActionResult<null>> {
  if (!(await getSessionUser())) return actionFail("UNAUTHENTICATED");
  if (typeof id !== "string" || !UUID_RE.test(id)) return actionFail("INVALID_INPUT");
  return apiAction("withdrawHostDocumentAction", async () => {
    await api(`/host/documents/${id}`, { method: "DELETE" });
    revalidatePath("/", "layout");
    return null;
  });
}
