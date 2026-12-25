"use server";

import { revalidatePath } from "next/cache";
import { type ActionErrorCode, type ActionResult, actionFail, actionOk } from "@/lib/action-result";
import { ApiError, api, rowsOf } from "@/lib/api/client";
import { failFromError } from "@/lib/api/errors";
import type { ApiGuestBooking } from "@/lib/api/bookings";
import { HOST_REPORT_REASONS, MIN_REPORT_LENGTH, MIN_REVIEW_LENGTH, type HostReportReason } from "@/lib/reviews";
import { getSessionUser } from "@/lib/server/session";

/**
 * Reviews of finished stays and reports about hosts. The backend decides who
 * may review (the guest of a stay that is over, within 14 days, once) and
 * notifies the BLADUS team of a report.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const clean = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

const CODES: Record<string, ActionErrorCode> = {
  booking_not_completed: "REVIEW_NOT_ALLOWED",
  review_window_closed: "REVIEW_NOT_ALLOWED",
  review_exists: "REVIEW_EXISTS",
  already_reported: "ALREADY_REPORTED",
  cannot_report_self: "CANNOT_REPORT_SELF",
};

function fail<T>(error: unknown, where: string): ActionResult<T> {
  const code = error instanceof ApiError ? CODES[error.code] : undefined;
  return code ? actionFail<T>(code) : failFromError<T>(error, where);
}

/** The guest reviews one of their finished stays: 1 to 5 stars and a description. */
export async function submitReviewAction(
  bookingId: string,
  input: { rating: number; comment: string; locale: string },
): Promise<ActionResult<null>> {
  if (!(await getSessionUser())) return actionFail("UNAUTHENTICATED");
  if (!isUuid(bookingId)) return actionFail("NOT_FOUND");
  const rating = input?.rating;
  const comment = clean(input?.comment, 4000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length < MIN_REVIEW_LENGTH) {
    return actionFail("INVALID_INPUT");
  }
  const language = input.locale === "fr" || input.locale === "ar" ? input.locale : "en";
  try {
    await api(`/me/bookings/${bookingId}/review`, { method: "POST", body: { rating_overall: rating, comment, language } });
    revalidatePath("/", "layout");
    return actionOk(null);
  } catch (error) {
    return fail(error, "submitReviewAction");
  }
}

/** My finished stay at this listing that still waits for a review, or null (also when signed out). */
export async function getReviewableStayAction(listingId: string): Promise<ActionResult<string | null>> {
  if (!isUuid(listingId) || !(await getSessionUser())) return actionOk(null);
  try {
    const page = await api<unknown>("/me/bookings", { query: { listing: listingId, status: "confirmed,completed" } });
    return actionOk(rowsOf<ApiGuestBooking>(page).find((b) => b.can_review)?.id ?? null);
  } catch (error) {
    return fail(error, "getReviewableStayAction");
  }
}

/** Report a host (a person or an organisation) to the BLADUS team. */
export async function reportHostAction(
  target: { userId: string } | { hostAccountId: string },
  input: { reason: HostReportReason; note: string },
): Promise<ActionResult<null>> {
  if (!(await getSessionUser())) return actionFail("UNAUTHENTICATED");
  const id = target && ("userId" in target ? target.userId : target.hostAccountId);
  if (!isUuid(id)) return actionFail("NOT_FOUND");
  const note = clean(input?.note, 2000);
  if (!HOST_REPORT_REASONS.includes(input?.reason) || note.length < MIN_REPORT_LENGTH) return actionFail("INVALID_INPUT");
  try {
    await api("/host-reports", {
      method: "POST",
      body: { ...("userId" in target ? { user_id: id } : { host_account_id: id }), reason_code: input.reason, note },
    });
    return actionOk(null);
  } catch (error) {
    return fail(error, "reportHostAction");
  }
}
