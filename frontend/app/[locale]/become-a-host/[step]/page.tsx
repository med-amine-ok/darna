import { hostPageMetadata } from "@/components/host/hostMetadata";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/server/session";
import { getHostContext } from "@/lib/server/host-context";
import BecomeHostFlow from "@/components/host/BecomeHostFlow";
import { loadFlowConfigs, loadLatestDraft } from "@/lib/api/onboarding";
import { loadIndividualApplication } from "@/lib/api/host-application";

export const dynamic = "force-dynamic";

export function generateMetadata({ params }: { params: { locale: string } }) {
  return hostPageMetadata(params.locale, "becomeHost");
}

export default async function BecomeHostStepPage({
  params,
}: {
  params: { locale: string; step: string };
}) {
  const locale = params?.locale || "en";
  const currentUser = await getSessionUser();

  if (!currentUser) {
    redirect(`/${locale}/login?callbackUrl=/${locale}/become-a-host/${params.step}`);
  }

  const [flowSteps, initialDraft, soloApplication] = await Promise.all([
    loadFlowConfigs(),
    loadLatestDraft(),
    loadIndividualApplication(),
  ]);

  // Existing hosts add listings from host mode ("Create a listing"), not from
  // the onboarding wizard: old links to /become-a-host/<n> land there. A solo
  // host whose application is pending or refused continues it here
  // (/become-a-host/individual); an approved one goes to the listing wizard.
  const soloStep = /^\d+$/.test(params.step) || /^(individual|solo)(-\d+)?$/.test(params.step);
  if (soloStep && soloApplication?.status === "approved") redirect(`/${locale}/host/listings/new`);
  if (/^\d+$/.test(params.step) && !soloApplication) {
    const ctx = await getHostContext();
    if (ctx && ctx.isOrgHost && ctx.organization) redirect(`/${locale}/host/listings/new`);
  }

  return (
    <BecomeHostFlow
      initialStep={params.step}
      currentUserId={currentUser.id}
      flowSteps={flowSteps}
      initialDraft={initialDraft}
      soloApplication={soloApplication}
    />
  );
}
