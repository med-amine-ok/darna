"use server";

import { revalidatePath } from "next/cache";
import type { HostType } from "@/types";
import { ActionResult, actionFail, actionOk } from "@/lib/action-result";
import { getSessionUser, refreshSession } from "@/lib/server/session";
import { ApiError, api, newIdempotencyKey } from "@/lib/api/client";
import { apiAction, failFromError, failWithFields, fieldErrorsOf } from "@/lib/api/errors";
import { toE164 } from "@/lib/api/account";
import { isHostType, loadFlow, normaliseAnswers } from "@/lib/api/onboarding";
import type { ApiOrganization } from "@/lib/api/organization";
import {
  toIndividualApplication,
  type ApiIndividualApplication,
  type IndividualApplication,
} from "@/lib/api/host-application";

/**
 * Becoming a host goes only through onboarding drafts (BR-HST-01/02):
 * PUT /host/onboarding/drafts/{host_type} keeps the answers, POST .../submit
 * creates the host account (verification starts at "applied"). The answers
 * are keyed by the field ids of the published flow (GET /onboarding-flows).
 */

/** Organisation details the flows do not ask, saved on the new organisation after submit. */
export interface OrganizationExtras {
  businessEmail?: string;
  businessPhone?: string;
  description?: string;
  teamSizeEstimate?: "1" | "2-10" | "11-50" | "50+";
  hotelAmenities?: string[];
  hostelFacilities?: string[];
  totalRoomCount?: number;
}

export interface HostOnboardingInput {
  hostType: HostType;
  /** Every answer so far, keyed by flow field id (unknown ids are dropped on the server). */
  answers: Record<string, unknown>;
  organization?: OrganizationExtras;
}

export interface HostOnboardingResult {
  hostType: HostType;
  hostAccountId: string;
  organizationId: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Turn a 422 of the drafts API into the most helpful action error. */
function onboardingFail<T>(error: unknown, where: string): ActionResult<T> {
  if (error instanceof ApiError && error.status === 422) {
    if (error.code === "onboarding_incomplete") return actionFail("ONBOARDING_INCOMPLETE");
    const fields = error.errors ? Object.keys(error.errors) : [];
    if (fields.some((f) => /phone/i.test(f))) return actionFail("INVALID_PHONE");
    if (fields.some((f) => /email/i.test(f))) return actionFail("INVALID_EMAIL");
    return actionFail("HOST_DETAILS_MISSING");
  }
  if (error instanceof ApiError && error.code === "flow_not_published") return actionFail("NOT_FOUND");
  return failFromError<T>(error, where);
}

/** PUT the draft; unknown field ids (flow changed since the draft began) are dropped and the save retried once. */
async function putDraft(hostType: HostType, currentStep: string, answers: Record<string, unknown>): Promise<void> {
  const path = `/host/onboarding/drafts/${hostType}`;
  try {
    await api(path, { method: "PUT", body: { current_step: currentStep, answers } });
  } catch (error) {
    if (error instanceof ApiError && error.code === "unknown_field" && error.errors) {
      const unknown = new Set(Object.keys(error.errors));
      const kept = Object.fromEntries(Object.entries(answers).filter(([key]) => !unknown.has(key)));
      await api(path, { method: "PUT", body: { current_step: currentStep, answers: kept } });
      return;
    }
    throw error;
  }
}

/** Save and exit: keep the answers and the step reached on the server (one draft per host type). */
export async function saveHostDraftAction(
  hostType: HostType,
  stepIndex: number,
  answers: Record<string, unknown>,
): Promise<ActionResult<null>> {
  if (!(await getSessionUser())) return actionFail("UNAUTHENTICATED");
  if (!isHostType(hostType) || !answers || typeof answers !== "object") return actionFail("INVALID_INPUT");
  const flow = await loadFlow(hostType);
  if (!flow?.steps.length) return actionFail("SERVER_ERROR");
  const index = Math.min(Math.max(0, Math.floor(Number(stepIndex) || 0)), flow.steps.length - 1);
  try {
    await putDraft(hostType, flow.steps[index].id, normaliseAnswers(flow.steps, answers));
    return actionOk(null);
  } catch (error) {
    return onboardingFail(error, "saveHostDraftAction");
  }
}

/** Abandon the draft in progress (nothing to abandon is fine). */
export async function discardHostDraftAction(hostType: HostType): Promise<ActionResult<null>> {
  if (!(await getSessionUser())) return actionFail("UNAUTHENTICATED");
  if (!isHostType(hostType)) return actionFail("INVALID_INPUT");
  try {
    await api(`/host/onboarding/drafts/${hostType}`, { method: "DELETE" });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) return failFromError(error, "discardHostDraftAction");
  }
  return actionOk(null);
}

/** Best effort: details of the new organisation the flows do not ask (contacts, amenities). */
async function saveOrganizationExtras(extras: OrganizationExtras | undefined): Promise<void> {
  if (!extras) return;
  try {
    const org = await api<ApiOrganization>("/host/organization");
    const patch: Record<string, unknown> = {};
    const email = extras.businessEmail?.trim().toLowerCase();
    if (email && EMAIL_RE.test(email) && !org.business_email) patch.business_email = email;
    const phone = extras.businessPhone ? toE164(extras.businessPhone) : "";
    if (phone && !org.business_phone_e164) patch.business_phone_e164 = phone;
    const description = extras.description?.trim();
    if (description && !org.description) patch.description = description.slice(0, 4000);
    const policies: Record<string, unknown> = { ...(org.policies ?? {}) };
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 40) : undefined);
    if (list(extras.hotelAmenities)?.length) policies.hotel_amenities = list(extras.hotelAmenities);
    if (list(extras.hostelFacilities)?.length) policies.hostel_facilities = list(extras.hostelFacilities);
    if (typeof extras.totalRoomCount === "number" && extras.totalRoomCount > 0) {
      policies.total_room_count = Math.round(extras.totalRoomCount);
    }
    if (extras.teamSizeEstimate) policies.team_size_estimate = extras.teamSizeEstimate;
    if (JSON.stringify(policies) !== JSON.stringify(org.policies ?? {})) patch.policies = policies;
    if (Object.keys(patch).length) await api("/host/organization", { method: "PATCH", body: patch });
  } catch (error) {
    console.error("[completeHostOnboardingAction] organisation details not saved", error);
  }
}

/**
 * Finish "become a host": save the final answers in the draft, submit it
 * (the backend creates the host account, and for agencies, hotels and
 * hostels the organisation with the caller as owner), switch the session to
 * the new workspace. The first listing is created afterwards by the screen
 * with createMyListingAction, in the new workspace.
 */
export async function completeHostOnboardingAction(
  input: HostOnboardingInput,
): Promise<ActionResult<HostOnboardingResult>> {
  const user = await getSessionUser();
  if (!user) return actionFail("UNAUTHENTICATED");
  if (!input || typeof input !== "object" || !isHostType(input.hostType)) return actionFail("INVALID_INPUT");
  if (!input.answers || typeof input.answers !== "object") return actionFail("INVALID_INPUT");
  const hostType = input.hostType;

  const flow = await loadFlow(hostType);
  if (!flow?.steps.length) return actionFail("SERVER_ERROR");

  let result: { host_account_id: string; organization_id: string | null };
  try {
    await putDraft(hostType, flow.steps[flow.steps.length - 1].id, normaliseAnswers(flow.steps, input.answers));
    result = await api(`/host/onboarding/drafts/${hostType}/submit`, {
      method: "POST",
      idempotencyKey: newIdempotencyKey(),
    });
  } catch (error) {
    return onboardingFail(error, "completeHostOnboardingAction");
  }

  try {
    await refreshSession(user, result.host_account_id);
  } catch (error) {
    console.error("[completeHostOnboardingAction] workspace switch failed", error);
  }
  if (hostType !== "individual") await saveOrganizationExtras(input.organization);
  revalidatePath("/", "layout");
  return actionOk({ hostType, hostAccountId: result.host_account_id, organizationId: result.organization_id });
}

/** Default booking approval mode of the active host account (PATCH /host/account, needs org.edit). */
export async function setBookingApprovalModeAction(mode: "instant" | "request"): Promise<ActionResult<null>> {
  const user = await getSessionUser();
  if (!user) return actionFail("UNAUTHENTICATED");
  if (mode !== "instant" && mode !== "request") return actionFail("INVALID_INPUT");
  return apiAction("setBookingApprovalModeAction", async () => {
    await api("/host/account", { method: "PATCH", body: { default_approval_mode: mode } });
    revalidatePath("/", "layout");
    return null;
  });
}

// ---------------------------------------------------------------------------
// Solo host application (identity first, admin approval, then listings)
// ---------------------------------------------------------------------------
export interface SoloApplicationInput {
  fullName?: string;
  birthDate?: string;
  phone?: string;
  idDocumentType?: "national_id" | "passport" | "";
  idDocumentNumber?: string;
  idDocumentUrl?: string;
  /** An uploaded ID document (upload purpose "document", in the solo host workspace). */
  idDocumentMediaId?: string;
  communeId?: number | null;
  addressLine?: string;
  approvalMode?: "instant" | "request";
}

/**
 * Save the solo host's identity (PUT /host/individual/application) and, with
 * `submit`, send it to the BLADUS team. The first save creates the solo host
 * account (pending), and the session switches to it so /host shows the
 * pending state. Validation refusals keep the field ids (params.fields).
 */
export async function saveSoloApplicationAction(
  input: SoloApplicationInput,
  submit: boolean,
): Promise<ActionResult<IndividualApplication>> {
  const user = await getSessionUser();
  if (!user) return actionFail("UNAUTHENTICATED");
  if (!input || typeof input !== "object") return actionFail("INVALID_INPUT");
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
  const body: Record<string, unknown> = { submit: submit === true };
  const fullName = text(input.fullName, 160);
  if (fullName !== undefined) body.full_name = fullName;
  if (typeof input.birthDate === "string") body.birth_date = /^\d{4}-\d{2}-\d{2}$/.test(input.birthDate) ? input.birthDate : null;
  if (typeof input.phone === "string" && input.phone.trim()) {
    const phone = toE164(input.phone);
    if (!phone) return actionFail("INVALID_PHONE");
    body.phone_e164 = phone;
  }
  if (input.idDocumentType === "national_id" || input.idDocumentType === "passport" || input.idDocumentType === "") {
    body.id_document_type = input.idDocumentType;
  }
  const idNumber = text(input.idDocumentNumber, 40);
  if (idNumber !== undefined) body.id_document_number = idNumber;
  const idUrl = text(input.idDocumentUrl, 500);
  if (idUrl) {
    if (!/^https?:\/\//i.test(idUrl)) return actionFail("INVALID_FIELDS", { fields: "id_document_url" });
    body.id_document_url = idUrl;
  }
  if (typeof input.idDocumentMediaId === "string" && input.idDocumentMediaId) {
    if (!/^[0-9a-f-]{36}$/i.test(input.idDocumentMediaId)) {
      return actionFail("INVALID_FIELDS", { fields: "id_document_media_id" });
    }
    body.id_document_media_id = input.idDocumentMediaId;
  }
  if (input.communeId === null) body.commune = null;
  else if (typeof input.communeId === "number" && Number.isInteger(input.communeId) && input.communeId > 0) {
    body.commune = input.communeId;
  }
  const address = text(input.addressLine, 255);
  if (address !== undefined) body.address_line = address;
  if (input.approvalMode === "instant" || input.approvalMode === "request") body.approval_mode = input.approvalMode;

  let saved: ApiIndividualApplication;
  try {
    saved = await api<ApiIndividualApplication>("/host/individual/application", { method: "PUT", body });
  } catch (error) {
    if (error instanceof ApiError && error.code === "application_incomplete") {
      return actionFail("APPLICATION_INCOMPLETE", { fields: fieldErrorsOf(error).join(",") });
    }
    return failWithFields(error, "saveSoloApplicationAction");
  }
  try {
    await refreshSession(user, saved.host_account_id);
  } catch (error) {
    console.error("[saveSoloApplicationAction] workspace switch failed", error);
  }
  revalidatePath("/", "layout");
  return actionOk(toIndividualApplication(saved));
}

/** A wilaya or commune of the /geo API, named in the visitor's language. */
export interface GeoOption {
  id: number;
  name: string;
  lat: number | null;
  lng: number | null;
}

type ApiGeoRow = { name: string; name_fr: string; name_ar: string; name_en: string; latitude: string | number | null; longitude: string | number | null };
const geoName = (row: ApiGeoRow, locale: string) =>
  (locale === "ar" ? row.name_ar : locale === "en" ? row.name_en : row.name_fr) || row.name;
const geoNum = (v: string | number | null) => (v === null || v === undefined || v === "" ? null : Number(v));

/** GET /geo/wilayas: the 69 wilayas for the host location pickers (code as id). */
export async function listGeoWilayasAction(locale: string): Promise<ActionResult<GeoOption[]>> {
  return apiAction("listGeoWilayasAction", async () => {
    const answer = await api<{ results?: (ApiGeoRow & { code: number })[] } | (ApiGeoRow & { code: number })[]>(
      "/geo/wilayas",
      { anonymous: true },
    );
    const rows = Array.isArray(answer) ? answer : answer.results ?? [];
    return rows
      .map((row) => ({ id: row.code, name: geoName(row, locale), lat: geoNum(row.latitude), lng: geoNum(row.longitude) }))
      .sort((a, b) => a.id - b.id);
  });
}

/** GET /geo/wilayas/{code}/communes: the communes of one wilaya, with their centre point. */
export async function listGeoCommunesAction(wilayaCode: number, locale: string): Promise<ActionResult<GeoOption[]>> {
  if (!Number.isInteger(wilayaCode) || wilayaCode < 1 || wilayaCode > 69) return actionFail("INVALID_INPUT");
  return apiAction("listGeoCommunesAction", async () => {
    const answer = await api<{ results?: (ApiGeoRow & { id: number })[] } | (ApiGeoRow & { id: number })[]>(
      `/geo/wilayas/${wilayaCode}/communes`,
      { anonymous: true },
    );
    const rows = Array.isArray(answer) ? answer : answer.results ?? [];
    return rows
      .map((row) => ({ id: row.id, name: geoName(row, locale), lat: geoNum(row.latitude), lng: geoNum(row.longitude) }))
      .sort((a, b) => a.name.localeCompare(b.name, locale));
  });
}
