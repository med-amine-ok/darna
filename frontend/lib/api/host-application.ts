import "server-only";
import { ApiError, api } from "./client";

/**
 * Solo host application (backend hosts ``/host/individual/application``,
 * BR-HST-01, BR-HST-03): the identity a solo host sends before an admin
 * approves the account. Listings can only be created once approved.
 */

/** GET/PUT /host/individual/application. */
export interface ApiIndividualApplication {
  host_account_id: string;
  verification_status: string;
  verification_note: string;
  submitted_at: string | null;
  approved_at: string | null;
  default_approval_mode: "instant" | "request";
  identity: {
    full_name: string;
    birth_date: string | null;
    phone_e164: string;
    id_document_type: "national_id" | "passport" | "";
    id_document_number: string;
    commune: { id: number; name: string; wilaya_code: number; wilaya_name: string } | null;
    address_line: string;
  } | null;
  id_document: {
    id?: string;
    doc_type: string;
    media_id?: string | null;
    file_url: string;
    status: string;
    rejection_reason: string;
  } | null;
}

/** Client-safe shape of the application (what the identity steps and the pending screens read). */
export interface IndividualApplication {
  hostAccountId: string;
  status: string;
  note: string;
  submittedAt: string | null;
  approvalMode: "instant" | "request";
  fullName: string;
  birthDate: string;
  phone: string;
  idDocumentType: "national_id" | "passport" | "";
  idDocumentNumber: string;
  idDocumentUrl: string;
  /** The uploaded ID document (private file), or "". */
  idDocumentMediaId: string;
  idDocumentStatus: string;
  idDocumentRejection: string;
  communeId: number | null;
  communeName: string;
  wilayaCode: number | null;
  addressLine: string;
}

export function toIndividualApplication(raw: ApiIndividualApplication): IndividualApplication {
  const id = raw.identity;
  return {
    hostAccountId: raw.host_account_id,
    status: raw.verification_status,
    note: raw.verification_note ?? "",
    submittedAt: raw.submitted_at,
    approvalMode: raw.default_approval_mode === "instant" ? "instant" : "request",
    fullName: id?.full_name ?? "",
    birthDate: id?.birth_date ?? "",
    phone: id?.phone_e164 ?? "",
    idDocumentType: id?.id_document_type ?? "",
    idDocumentNumber: id?.id_document_number ?? "",
    idDocumentUrl: raw.id_document?.file_url ?? "",
    idDocumentMediaId: raw.id_document?.media_id ?? "",
    idDocumentStatus: raw.id_document?.status ?? "",
    idDocumentRejection: raw.id_document?.rejection_reason ?? "",
    communeId: id?.commune?.id ?? null,
    communeName: id?.commune?.name ?? "",
    wilayaCode: id?.commune?.wilaya_code ?? null,
    addressLine: id?.address_line ?? "",
  };
}

/** The signed-in person's solo host application, or null (none yet, or the API cannot be read). */
export async function loadIndividualApplication(): Promise<IndividualApplication | null> {
  try {
    return toIndividualApplication(await api<ApiIndividualApplication>("/host/individual/application"));
  } catch (error) {
    if (!(error instanceof ApiError) || error.status >= 500) console.error("[loadIndividualApplication]", error);
    return null;
  }
}
