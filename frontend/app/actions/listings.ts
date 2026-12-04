"use server";

import { revalidatePath } from "next/cache";
import type { Listing } from "@/types";
import { ActionResult, actionFail, actionOk } from "@/lib/action-result";
import { ApiError } from "@/lib/api/client";
import { failWithFields, fieldErrorsOf } from "@/lib/api/errors";
import { getHostContext, hostMayPublishListing, soloHostAwaitingApproval } from "@/lib/server/host-context";
import {
  createListing,
  deleteListing,
  getHostListingById,
  getHostListingPhotos,
  replaceHostListingPhotos,
  submitListingForReview,
  type ListingGalleryPhoto,
  updateListing,
} from "@/lib/data/listings";

/**
 * Listing-specific API refusals with their own message; validation refusals
 * keep the field ids (params.fields) so the screen names the wrong field.
 */
function listingFail<T>(error: unknown, where: string): ActionResult<T> {
  if (error instanceof ApiError) {
    if (error.code === "experience_type_required" || error.code === "experience_type_not_allowed") {
      return actionFail("EXPERIENCE_TYPE_REQUIRED");
    }
    if (error.code === "listing_incomplete") {
      return actionFail("LISTING_INCOMPLETE", { fields: fieldErrorsOf(error).join(",") });
    }
  }
  return failWithFields<T>(error, where);
}

/** Result of creating a listing: always a draft first, submitted only on an explicit confirm. */
export interface CreatedListingResult {
  id: string;
  submitted: boolean;
  /** The confirm was refused (the draft is kept): code and missing field ids. */
  submitError?: { code: string; fields: string[] };
}

/**
 * An existing host creates a listing from host mode (/host/listings/new).
 * The API creates it in the session's active workspace (POST /host/listings)
 * and re-checks the offer rule (403 host_offer_not_allowed) and, for solo
 * hosts, the approval (403 host_not_approved); the checks here only answer
 * early. The listing is saved as a DRAFT; it is sent to review only when the
 * host pressed "Confirm and submit" (`submit: true` in the input).
 */
export async function createMyListingAction(input: unknown): Promise<ActionResult<CreatedListingResult>> {
  const ctx = await getHostContext();
  if (!ctx) return actionFail("UNAUTHENTICATED");
  if (ctx.isOrgHost && !ctx.organization) return actionFail("FORBIDDEN");
  if (!input || typeof input !== "object") return actionFail("INVALID_INPUT");
  if (soloHostAwaitingApproval(ctx)) return actionFail("HOST_NOT_APPROVED");
  if (!hostMayPublishListing(ctx.hostType, input)) return actionFail("HOST_OFFER_NOT_ALLOWED");

  try {
    const created = await createListing(
      ctx.organization
        ? { hostUserId: ctx.user.id, organizationId: ctx.organization.id, businessCategory: ctx.organization.businessCategory }
        : { hostUserId: ctx.user.id },
      input,
    );
    revalidatePath("/", "layout");
    const refused = created.submitError ? listingFail<never>(created.submitError, "createMyListingAction.submit") : null;
    return actionOk({
      id: created.listing.id,
      submitted: created.submitted,
      submitError:
        refused && !refused.ok
          ? { code: refused.code, fields: String(refused.params?.fields ?? "").split(",").filter(Boolean) }
          : undefined,
    });
  } catch (error) {
    return listingFail(error, "createMyListingAction");
  }
}

/**
 * "Confirm and submit" of a saved draft (host listings page): the host
 * explicitly sends it to review. 422 LISTING_INCOMPLETE (with the missing
 * fields) when something is still missing; the listing stays a draft.
 */
export async function submitMyListingAction(listingId: string): Promise<ActionResult<Listing>> {
  const ctx = await getHostContext();
  if (!ctx) return actionFail("UNAUTHENTICATED");
  if (typeof listingId !== "string") return actionFail("INVALID_INPUT");
  if (soloHostAwaitingApproval(ctx)) return actionFail("HOST_NOT_APPROVED");
  try {
    const listing = await submitListingForReview(listingId);
    if (!listing) return actionFail("NOT_FOUND");
    revalidatePath("/", "layout");
    return actionOk(listing);
  } catch (error) {
    return listingFail(error, "submitMyListingAction");
  }
}

/**
 * Owner edits one of their listings: content fields (PATCH), `status`
 * ("active" submits or resumes, "draft" pauses or withdraws) and `roomTypes`
 * (synced with /room-types). The API decides ownership (404 for anyone else).
 */
export async function updateMyListingAction(listingId: string, patch: unknown): Promise<ActionResult<Listing>> {
  const ctx = await getHostContext();
  if (!ctx) return actionFail("UNAUTHENTICATED");
  if (typeof listingId !== "string") return actionFail("INVALID_INPUT");
  const listing = await getHostListingById(listingId);
  if (!listing) return actionFail("NOT_FOUND");

  const p = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : null;
  if (!p) return actionFail("INVALID_INPUT");
  if (p.category !== undefined && p.category !== listing.category) {
    // The API locks the vertical of an existing listing (vertical_locked).
    return actionFail("HOST_OFFER_NOT_ALLOWED");
  }

  try {
    const updated = await updateListing(listing.id, p);
    if (!updated) return actionFail("NOT_FOUND");
    revalidatePath("/", "layout");
    return actionOk(updated);
  } catch (error) {
    return listingFail(error, "updateMyListingAction");
  }
}

export async function deleteMyListingAction(listingId: string): Promise<ActionResult<{ id: string }>> {
  const ctx = await getHostContext();
  if (!ctx) return actionFail("UNAUTHENTICATED");
  if (typeof listingId !== "string") return actionFail("INVALID_INPUT");
  try {
    const ok = await deleteListing(listingId);
    if (!ok) return actionFail("NOT_FOUND");
    revalidatePath("/", "layout");
    return actionOk({ id: listingId });
  } catch (error) {
    return listingFail(error, "deleteMyListingAction");
  }
}

/** The gallery of one of my listings (photo manager). */
export async function getMyListingPhotosAction(listingId: string): Promise<ActionResult<ListingGalleryPhoto[]>> {
  const ctx = await getHostContext();
  if (!ctx) return actionFail("UNAUTHENTICATED");
  if (typeof listingId !== "string") return actionFail("INVALID_INPUT");
  try {
    const photos = await getHostListingPhotos(listingId);
    return photos ? actionOk(photos) : actionFail("NOT_FOUND");
  } catch (error) {
    return listingFail(error, "getMyListingPhotosAction");
  }
}

/**
 * Save the gallery of one of my listings: `refs` in order, the first is the
 * cover; new uploads (their ids) join, photos left out are deleted. A live
 * listing whose gallery changed goes back to review (BR-LST-02).
 */
export async function saveMyListingPhotosAction(
  listingId: string,
  refs: string[],
): Promise<ActionResult<{ photos: ListingGalleryPhoto[]; listing: Listing | null }>> {
  const ctx = await getHostContext();
  if (!ctx) return actionFail("UNAUTHENTICATED");
  if (typeof listingId !== "string" || !Array.isArray(refs) || refs.some((r) => typeof r !== "string")) {
    return actionFail("INVALID_INPUT");
  }
  if (refs.length === 0) return actionFail("INVALID_INPUT");
  try {
    const photos = await replaceHostListingPhotos(listingId, refs.slice(0, 30));
    const listing = await getHostListingById(listingId);
    revalidatePath("/", "layout");
    return actionOk({ photos, listing });
  } catch (error) {
    return listingFail(error, "saveMyListingPhotosAction");
  }
}
