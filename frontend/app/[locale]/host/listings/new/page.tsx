import { hostPageMetadata } from "@/components/host/hostMetadata";
import { hostAccountBlocked, requireHostContext, soloHostAwaitingApproval } from "@/lib/server/host-context";
import { loadHostAccount } from "@/lib/api/host-account";
import BecomeHostFlow from "@/components/host/BecomeHostFlow";
import HostVerificationNotice from "@/components/host/HostVerificationNotice";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  return hostPageMetadata(params.locale, "newListing");
}

/**
 * "Create a listing" for existing hosts (inside host mode). Reuses the listing
 * wizard steps but only offers what the active workspace may publish
 * (lib/catalog-types.ts HOST_ALLOWED_OFFERS): individuals a home or a vehicle,
 * agencies an experience or a trip, hotels/hostels a property with room types.
 * The server action re-checks the rule.
 */
export default async function NewHostListingPage(
  props: {
    params: Promise<{ locale: string }>;
    searchParams?: Promise<{ offer?: string | string[]; step?: string | string[] }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const ctx = await requireHostContext(params?.locale || "en", "/host/listings/new");
  const offer = typeof searchParams?.offer === "string" ? searchParams.offer : null;
  const step = typeof searchParams?.step === "string" ? searchParams.step : undefined;

  // A solo host creates listings only once BLADUS approved the account (the API refuses too).
  // A suspended or banned host (any type) cannot create anything either.
  if (soloHostAwaitingApproval(ctx) || hostAccountBlocked(ctx)) {
    const account = await loadHostAccount();
    return (
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <HostVerificationNotice status={ctx.verificationStatus} note={account?.verificationNote} hostType={ctx.hostType} />
      </div>
    );
  }

  return (
    <BecomeHostFlow
      mode="create"
      workspaceType={ctx.hostType}
      initialOffer={offer}
      initialStep={step}
      currentUserId={ctx.user.id}
    />
  );
}
