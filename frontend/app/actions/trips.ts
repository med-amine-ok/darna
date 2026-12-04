"use server";

import { revalidatePath } from "next/cache";
import type { Trip, TripItineraryDay } from "@/types";
import { ActionResult, actionFail, actionOk } from "@/lib/action-result";
import { ApiError } from "@/lib/api/client";
import { failWithFields, fieldErrorsOf } from "@/lib/api/errors";
import { getHostContext } from "@/lib/server/host-context";
import { createTrip, deleteTrip, TripInput, updateTrip } from "@/lib/data/trips";
import { isValidPriceDzd, PRICE_MAX_DZD, PRICE_MIN_DZD } from "@/lib/booking/config";
import { isTripType } from "@/lib/catalog-types";

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
function int(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" ? Math.round(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
/** Photos are kept as http(s) links until media uploads exist (backend BR-MED-01). */
const isAllowedImageUrl = (v: unknown): v is string => typeof v === "string" && /^https?:\/\//i.test(v) && v.length <= 500;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** {url: media_id} of uploaded photos (only well formed pairs; the API checks ownership). */
function photoMediaOf(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [url, id] of Object.entries(v as Record<string, unknown>).slice(0, 31)) {
    if (isAllowedImageUrl(url) && typeof id === "string" && UUID_RE.test(id)) out[url] = id;
  }
  return out;
}

function strList(v: unknown, maxItems = 40, maxLen = 300): string[] {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems)
    : [];
}

/** Search facts of a trip (backend catalog/attributes.py TRIP_ATTRIBUTES); the API validates them again. */
function tripAttributes(v: unknown): Record<string, string | boolean> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const raw = v as Record<string, unknown>;
  const out: Record<string, string | boolean> = {};
  for (const key of ["transport_included", "accommodation_included", "meals_included"] as const) {
    if (typeof raw[key] === "boolean") out[key] = raw[key] as boolean;
  }
  if (raw.difficulty === "easy" || raw.difficulty === "moderate" || raw.difficulty === "challenging") {
    out.difficulty = raw.difficulty;
  }
  return out;
}

function sanitizeTripInput(input: unknown, organizationId: string): TripInput | null {
  if (!input || typeof input !== "object") return null;
  const d = input as Record<string, unknown>;
  const title = str(d.title, 200);
  if (!title) return null;

  const itinerary: TripItineraryDay[] = Array.isArray(d.itinerary)
    ? d.itinerary.slice(0, 60).map((raw, i) => {
        const day = (raw || {}) as Record<string, unknown>;
        return {
          day: int(day.day, 1, 365, i + 1),
          title: str(day.title, 200),
          description: str(day.description, 4000),
          activities: strList(day.activities, 30, 200),
          meals: str(day.meals, 200) || undefined,
          accommodation: str(day.accommodation, 200) || undefined,
        };
      })
    : [];

  const minGroupSize = int(d.minGroupSize, 1, 500, 1);
  const maxGroupSize = Math.max(minGroupSize, int(d.maxGroupSize, 1, 500, 12));
  const coverPhoto = isAllowedImageUrl(d.coverPhoto) ? d.coverPhoto : "";
  const departureDates = strList(d.departureDates, 100, 10).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
  const cancellationPolicy =
    d.cancellationPolicy === "moderate" || d.cancellationPolicy === "strict" ? d.cancellationPolicy : "flexible";
  const time = (v: unknown) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : undefined);
  const latlng =
    Array.isArray(d.latlng) &&
    d.latlng.length === 2 &&
    d.latlng.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    Math.abs(d.latlng[0] as number) <= 90 &&
    Math.abs(d.latlng[1] as number) <= 180
      ? ([d.latlng[0], d.latlng[1]] as [number, number])
      : undefined;
  const communeId = typeof d.communeId === "number" && Number.isInteger(d.communeId) && d.communeId > 0 ? d.communeId : undefined;

  return {
    title,
    description: str(d.description, 8000),
    coverPhoto,
    gallery: (Array.isArray(d.gallery) ? d.gallery : []).filter(isAllowedImageUrl).slice(0, 30),
    photoMedia: photoMediaOf(d.photoMedia),
    itinerary,
    durationDays: int(d.durationDays, 1, 365, Math.max(1, itinerary.length)),
    minGroupSize,
    maxGroupSize,
    pricePerPerson: int(d.pricePerPerson, 1, 100_000_000, 1),
    inclusions: strList(d.inclusions),
    exclusions: strList(d.exclusions),
    meetingPoint: str(d.meetingPoint, 300),
    city: str(d.city, 120),
    locationValue: str(d.locationValue, 120),
    cancellationPolicy,
    // Always created as a draft; `submit` is the explicit "Confirm and submit".
    status: "draft",
    submit: d.submit === true,
    communeId,
    latlng,
    departureTime: time(d.departureTime),
    attributes: tripAttributes(d.attributes),
    returnTime: time(d.returnTime),
    departureDates,
    organizationId,
    // Validated by the caller (required, one of TRIP_TYPES).
    tripType: isTripType(d.tripType) ? d.tripType : undefined,
  };
}

/** The agency workspace of the session (trips are an agency-only product), or null. */
async function agencyContext() {
  const ctx = await getHostContext();
  return ctx && ctx.hostType === "agency" && ctx.organization ? ctx : null;
}

function tripFail<T>(error: unknown, where: string): ActionResult<T> {
  if (error instanceof ApiError && error.code === "trip_type_required") return actionFail("TRIP_TYPE_REQUIRED");
  if (error instanceof ApiError && error.code === "listing_incomplete") {
    return actionFail("LISTING_INCOMPLETE", { fields: fieldErrorsOf(error).join(",") });
  }
  return failWithFields<T>(error, where);
}

/** A created trip: always a draft first; `submitted` only after an explicit confirm the API accepted. */
export interface CreatedTripResult {
  trip: Trip;
  submitted: boolean;
  submitError?: { code: string; fields: string[] };
}

/**
 * Agencies only; the API creates the trip in the session's workspace as a
 * DRAFT. With `submit: true` (the "Confirm and submit" button after the
 * review summary) it is then sent to review; a refused confirm keeps the draft.
 */
export async function createTripAction(input: unknown): Promise<ActionResult<CreatedTripResult>> {
  const ctx = await agencyContext();
  if (!ctx) return actionFail("AGENCY_ONLY");

  const raw = (input || {}) as Record<string, unknown>;
  if (typeof raw.minGroupSize === "number" && typeof raw.maxGroupSize === "number" && raw.minGroupSize > raw.maxGroupSize) {
    return actionFail("GROUP_SIZE_RANGE");
  }
  if (!isValidPriceDzd(raw.pricePerPerson)) {
    return actionFail("PRICE_RANGE", { min: PRICE_MIN_DZD, max: PRICE_MAX_DZD });
  }
  // Trip type is required and must be one of the canonical TRIP_TYPES.
  if (!isTripType(raw.tripType)) return actionFail("TRIP_TYPE_REQUIRED");
  const data = sanitizeTripInput(input, ctx.organization!.id);
  if (!data) return actionFail("TRIP_TITLE_REQUIRED");

  try {
    const created = await createTrip(data);
    revalidatePath("/", "layout");
    const refused = created.submitError ? tripFail<never>(created.submitError, "createTripAction.submit") : null;
    return actionOk({
      trip: created.trip,
      submitted: created.submitted,
      submitError:
        refused && !refused.ok
          ? { code: refused.code, fields: String(refused.params?.fields ?? "").split(",").filter(Boolean) }
          : undefined,
    });
  } catch (error) {
    return tripFail(error, "createTripAction");
  }
}

/** "active" resumes or submits for review; "draft" pauses or withdraws (the API checks the move). */
export async function setTripStatusAction(tripId: string, status: "active" | "draft"): Promise<ActionResult<Trip>> {
  const ctx = await agencyContext();
  if (!ctx) return actionFail("FORBIDDEN");
  if (typeof tripId !== "string") return actionFail("INVALID_INPUT");
  if (status !== "active" && status !== "draft") return actionFail("INVALID_INPUT");
  try {
    const updated = await updateTrip(tripId, { status });
    if (!updated) return actionFail("NOT_FOUND");
    revalidatePath("/", "layout");
    return actionOk(updated);
  } catch (error) {
    return tripFail(error, "setTripStatusAction");
  }
}

export async function deleteTripAction(tripId: string): Promise<ActionResult<{ id: string }>> {
  const ctx = await agencyContext();
  if (!ctx) return actionFail("FORBIDDEN");
  if (typeof tripId !== "string") return actionFail("INVALID_INPUT");
  try {
    const ok = await deleteTrip(tripId);
    if (!ok) return actionFail("NOT_FOUND");
    revalidatePath("/", "layout");
    return actionOk({ id: tripId });
  } catch (error) {
    return tripFail(error, "deleteTripAction");
  }
}
