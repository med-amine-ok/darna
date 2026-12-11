import { hostPageMetadata } from "@/components/host/hostMetadata";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/server/session";
import { getHostContext } from "@/lib/server/host-context";
import BecomeHostFlow from "@/components/host/BecomeHostFlow";
import { loadFlowConfigs, loadLatestDraft } from "@/lib/api/onboarding";
import { loadIndividualApplication } from "@/lib/api/host-application";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  return hostPageMetadata(params.locale, "becomeHost");
}

/**
 * /become-a-host and every step URL (/become-a-host/agency-3, /become-a-host/individual-2...).
 *
 * One page on purpose: the flow pushes a history entry per step, and a server action
 * (registering, which re-issues the session) refreshes the current URL. With two pages
 * (root and [step]) that refresh swapped the page and lost every answer typed so far.
 */
export default async function BecomeHostPage(
  props: {
    params: Promise<{ locale: string; step?: string[] }>;
  }
) {
  const params = await props.params;
  const locale = params?.locale || "en";
  const step = params.step?.[0] ?? "0";
  const currentUser = await getSessionUser();

  if (!currentUser) {
    const back = step === "0" ? `/${locale}/become-a-host` : `/${locale}/become-a-host/${step}`;
    redirect(`/${locale}/login?callbackUrl=${back}`);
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
  if (step !== "0") {
    const soloStep = /^\d+$/.test(step) || /^(individual|solo)(-\d+)?$/.test(step);
    if (soloStep && soloApplication?.status === "approved") redirect(`/${locale}/host/listings/new`);
    if (/^\d+$/.test(step) && !soloApplication) {
      const ctx = await getHostContext();
      if (ctx && ctx.isOrgHost && ctx.organization) redirect(`/${locale}/host/listings/new`);
    }
  }

  return (
    <BecomeHostFlow
      initialStep={step}
      currentUserId={currentUser.id}
      flowSteps={flowSteps}
      initialDraft={initialDraft}
      soloApplication={soloApplication}
    />
  );
}
