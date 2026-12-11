import { hostPageMetadata } from "@/components/host/hostMetadata";
import { requireHostContext, hostOwnerKey } from "@/lib/server/host-context";
import { getHostListings } from "@/lib/data/listings";
import { attachListings, loadHostReservations } from "@/lib/data/reservations";
import { getOverridesForListings } from "@/lib/data/calendar";
import HostCalendarClient from "@/components/host/HostCalendarClient";
import HostCalendarOverview from "@/components/host/calendar/HostCalendarOverview";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  return hostPageMetadata(params.locale, "calendar");
}

/**
 * Host calendar. Without ``?listing=`` it shows one card per listing (month figures and the
 * next 30 days); with ``?listing=<id>`` it opens that listing's own calendar and stats.
 */
export default async function HostCalendarPage(
  props: {
    params: Promise<{ locale: string }>;
    searchParams?: Promise<{ listing?: string | string[] }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const ctx = await requireHostContext(params?.locale || "en", "/host/calendar");
  const owner = hostOwnerKey(ctx);

  const [hostListings, { data: rows, failed }] = await Promise.all([getHostListings(owner), loadHostReservations()]);
  const reservations = attachListings(rows, hostListings);
  const overrides = await getOverridesForListings(hostListings.map((l) => l.id));

  const wanted = Array.isArray(searchParams?.listing) ? searchParams?.listing[0] : searchParams?.listing;
  const listingId = wanted && hostListings.some((l) => l.id === wanted) ? wanted : undefined;

  if (!listingId) {
    return (
      <HostCalendarOverview hostListings={hostListings} reservations={reservations} overrides={overrides} loadFailed={failed} />
    );
  }

  return (
    <HostCalendarClient
      key={listingId}
      initialListingId={listingId}
      hostListings={hostListings}
      reservations={reservations}
      currentUser={ctx.user}
      overrides={overrides}
      loadFailed={failed}
    />
  );
}
