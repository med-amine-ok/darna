import { hostPageMetadata } from "@/components/host/hostMetadata";
import { requireHostContext, hostOwnerKey } from "@/lib/server/host-context";
import { getHostListings } from "@/lib/data/listings";
import { loadHostAccount } from "@/lib/api/host-account";
import { attachListings, loadHostReservations } from "@/lib/data/reservations";
import HostListingsClient from "@/components/host/HostListingsClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  return hostPageMetadata(params.locale, "listings");
}

export default async function HostListingsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const ctx = await requireHostContext(params?.locale || "en", "/host/listings");
  const [listings, account, bookings] = await Promise.all([
    getHostListings(hostOwnerKey(ctx)),
    ctx.verificationStatus === "approved" ? Promise.resolve(null) : loadHostAccount(),
    // Only requests to book are shown here; a failed load just hides the section.
    loadHostReservations(),
  ]);

  return (
    <HostListingsClient
      initialListings={listings}
      currentUser={{ ...ctx.user, hostType: ctx.hostType }}
      verification={{ status: ctx.verificationStatus, note: account?.verificationNote ?? "" }}
      initialReservations={attachListings(bookings.data.filter((r) => r.status === "pending"), listings)}
    />
  );
}
