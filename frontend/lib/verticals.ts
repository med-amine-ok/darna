/**
 * Listing kinds switched off for now. Hidden from the home page, the search bar, favourites
 * filters and host creation; the backend hides their listings too (settings.HIDDEN_VERTICALS).
 *
 * Override with NEXT_PUBLIC_HIDDEN_VERTICALS (comma list, empty string = everything on).
 * Keep it in step with the backend HIDDEN_VERTICALS setting.
 */
const DEFAULT_HIDDEN = "hotel,hostel,vehicle";

const raw = process.env.NEXT_PUBLIC_HIDDEN_VERTICALS ?? DEFAULT_HIDDEN;

export const HIDDEN_VERTICALS: readonly string[] = raw
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean);

/** True when this kind (home, hotel, hostel, experience, trip, vehicle) is offered on the site. */
export function isVerticalEnabled(vertical: string | null | undefined): boolean {
  return !vertical || !HIDDEN_VERTICALS.includes(vertical);
}

/** Host workspace types that only exist for a hidden kind (hotel and hostel properties). */
export function isHostTypeEnabled(hostType: string | null | undefined): boolean {
  if (hostType === "hotel") return isVerticalEnabled("hotel");
  if (hostType === "hostel") return isVerticalEnabled("hostel");
  return true;
}
