import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSessionUser } from "@/lib/server/session";
import SettingsClient from "@/components/settings/SettingsClient";
import { getNotificationPreferences } from "@/lib/data/notifications";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const t = await getTranslations({ locale: params.locale, namespace: "settings" });
  return {
    title: t("metaTitle"),
    robots: { index: false, follow: false },
  };
}

export default async function SettingsPage(
  props: {
    params: Promise<{ locale: string }>;
  }
) {
  const params = await props.params;
  const locale = params?.locale || "en";
  // Both at once: the preferences need no answer from the session read.
  const [currentUser, notificationPreferences] = await Promise.all([
    getSessionUser(),
    getNotificationPreferences().catch(() => null),
  ]);

  if (!currentUser) {
    redirect(`/${locale}/login?callbackUrl=/${locale}/settings`);
  }

  return (
    <div className="min-h-[calc(100dvh-5rem)] bg-darnaBg pb-20 pt-8 sm:pt-12">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
        <SettingsClient currentUser={currentUser} notificationPreferences={notificationPreferences} />
      </div>
    </div>
  );
}
