/**
 * Public host profile routes, one per host category (client-safe):
 *  - individual hosts      /users/[userId]
 *  - travel agencies       /agencies/[organizationId]
 *  - hotels                /hotels/[organizationId]
 *  - hostels               /hostels/[organizationId]
 */
import type { PublicOrganization } from "@/types";

export type HostKind = "individual" | PublicOrganization["businessCategory"];

export const ORG_PROFILE_PATH: Record<PublicOrganization["businessCategory"], string> = {
  agency: "/agencies",
  hotel: "/hotels",
  hostel: "/hostels",
};

/** Profile link of an organisation: its public slug when known, else its id (the API accepts both). */
export function orgProfileHref(org: Pick<PublicOrganization, "id" | "businessCategory"> & { slug?: string }): string {
  return `${ORG_PROFILE_PATH[org.businessCategory]}/${encodeURIComponent(org.slug || org.id)}`;
}

/** Profile link of a person: their handle when known (/users/karim-m), else their id (both work). */
export function userProfileHref(userIdOrHandle: string, handle?: string | null): string {
  return `/users/${encodeURIComponent(handle || userIdOrHandle)}`;
}

/**
 * Public profile link from the API's profile reference (messaging ``other_party.profile``,
 * booking ``host`` / ``guest``): a person, or an organisation page. Null when unknown.
 */
export function profileHrefFrom(ref?: {
  user_id?: string | null;
  handle?: string | null;
  organization_slug?: string | null;
  business_category?: string | null;
} | null): string | null {
  if (!ref) return null;
  const category = ref.business_category as PublicOrganization["businessCategory"] | null | undefined;
  if (ref.organization_slug && category && category in ORG_PROFILE_PATH) {
    return `${ORG_PROFILE_PATH[category]}/${encodeURIComponent(ref.organization_slug)}`;
  }
  if (ref.user_id) return userProfileHref(ref.user_id, ref.handle);
  return null;
}

/** Who a listing is offered by, as shown on listing pages (built server-side). */
export interface HostProfileLink {
  kind: HostKind;
  name: string;
  image?: string | null;
  href: string;
}
