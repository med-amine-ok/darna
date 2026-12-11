import { hostPageMetadata } from "@/components/host/hostMetadata";
import { redirect } from "next/navigation";
import { hostAccountBlocked, requireHostContext } from "@/lib/server/host-context";
import HostVerificationNotice from "@/components/host/HostVerificationNotice";
import TripCreationClient from "@/components/host/agency/TripCreationClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  return hostPageMetadata(params.locale, "newTrip");
}

export default async function NewTripPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = params?.locale || "en";
  const ctx = await requireHostContext(locale, "/host/agency/trips/new");

  if (ctx.hostType !== "agency" || !ctx.organization) {
    redirect(`/${locale}/host/listings`);
  }

  // A suspended or banned agency cannot create trips (the API refuses too).
  if (hostAccountBlocked(ctx)) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <HostVerificationNotice status={ctx.verificationStatus} hostType={ctx.hostType} />
      </div>
    );
  }

  return <TripCreationClient currentUser={ctx.user} organization={ctx.organization} />;
}
