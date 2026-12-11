import "server-only";
import { cache } from "react";
import { getPublicListingById } from "@/lib/data/listings";
import { getPublicTripById } from "@/lib/data/trips";
import { getHostContext } from "@/lib/server/host-context";
import { hostOwnsListing, hostOwnsTrip } from "@/lib/server/authz";

/**
 * One listing or trip page = one API read of it.
 *
 * The page's layout (404 check), generateMetadata and the page itself all
 * need the same record. React's cache() shares one call per request between
 * them. Drafts and paused offers are shown to their owner only; the host
 * context that decides it loads alongside the public read, not before it.
 */

export const loadPublicListing = cache(async (listingId: string) => {
  const hostCtx = getHostContext().catch(() => null);
  return getPublicListingById(listingId, async (listing) => {
    const ctx = await hostCtx;
    return Boolean(ctx && hostOwnsListing(ctx, listing));
  });
});

export const loadPublicTrip = cache(async (tripId: string) => {
  const hostCtx = getHostContext().catch(() => null);
  return getPublicTripById(tripId, async (trip) => {
    const ctx = await hostCtx;
    return Boolean(ctx && hostOwnsTrip(ctx, trip));
  });
});
