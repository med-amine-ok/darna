import { hostPageMetadata } from "@/components/host/hostMetadata";
import { redirect } from "next/navigation";
import { requireHostContext, hostOwnerKey } from "@/lib/server/host-context";
import { attachListings, loadHostReservations } from "@/lib/data/reservations";
import { getHostListings } from "@/lib/data/listings";
import { getReviewsByUserId } from "@/lib/data/reviews";
import HostTodayClient from "@/components/host/HostTodayClient";
import HostVerificationNotice from "@/components/host/HostVerificationNotice";
import { loadHostAccount } from "@/lib/api/host-account";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  return hostPageMetadata(params.locale, "today");
}

export default async function HostTodayPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = params?.locale || "en";
  const ctx = await requireHostContext(locale);

  // Solo hosts use simplified 2-page interface centered on Listings & Bookings
  if (!ctx.isOrgHost) {
    redirect(`/${locale}/host/listings`);
  }

  // Everything is scoped to the host's own organization.
  const owner = hostOwnerKey(ctx);
  const [{ data: rows, failed }, listings, reviews] = await Promise.all([
    loadHostReservations(),
    getHostListings(owner),
    getReviewsByUserId(ctx.user.id),
  ]);

  const account = ctx.verificationStatus === "approved" ? null : await loadHostAccount();
  return (
    <>
      {ctx.verificationStatus !== "approved" && (
        <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 lg:px-8">
          <HostVerificationNotice status={ctx.verificationStatus} note={account?.verificationNote} hostType={ctx.hostType} />
        </div>
      )}
      <HostTodayClient
      currentUser={ctx.user}
      organization={ctx.organization}
      initialReservations={attachListings(rows, listings)}
      loadFailed={failed}
      listings={listings}
      reviews={reviews}
      />
    </>
  );
}
