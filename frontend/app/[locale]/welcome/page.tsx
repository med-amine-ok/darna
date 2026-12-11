import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSessionUser } from "@/lib/server/session";
import { safeCallbackUrl } from "@/lib/auth/callback-url";
import ProfileSetupWizard from "@/components/welcome/ProfileSetupWizard";
import Logo from "@/components/navbar/Logo";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const t = await getTranslations({ locale: params.locale, namespace: "welcome" });
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

/**
 * /welcome: 'complete your profile' right after sign-up (ACC-11). Signed-out
 * visitors go to login; people who already finished go on to where they were heading.
 */
export default async function WelcomePage(
  props: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ callbackUrl?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const locale = params.locale || "fr";
  const callbackUrl = safeCallbackUrl(searchParams.callbackUrl, locale);
  const user = await getSessionUser();
  if (!user) {
    redirect(`/${locale}/login?callbackUrl=${encodeURIComponent(`/${locale}/welcome`)}`);
  }
  if (user.profileComplete) {
    redirect(callbackUrl);
  }
  return (
    <div className="min-h-[100dvh] bg-darnaBg px-4 py-8 sm:py-12">
      <div className="mx-auto mb-8 flex w-full max-w-xl justify-center">
        <Logo variant="horizontal" interactive={false} />
      </div>
      <ProfileSetupWizard user={user} callbackUrl={callbackUrl} />
    </div>
  );
}
