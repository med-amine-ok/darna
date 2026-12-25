import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSessionUser } from "@/lib/server/session";
import { AccountPage } from "@/components/profile/AccountShell";
import { loadGuestReservations } from "@/lib/data/reservations";
import { Banner } from "@/components/ui";
import TripsClient from "@/components/trips/TripsClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;

  const {
    locale
  } = params;

  const t = await getTranslations({ locale, namespace: "trips" });
  return { title: t("meta.title"), robots: { index: false, follow: false } };
}

export default async function TripsPage(
  props: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string | string[] }>;
  }
) {
  const [params, { tab }] = await Promise.all([props.params, props.searchParams]);
  const locale = params?.locale || "en";
  const currentUser = await getSessionUser();

  if (!currentUser) {
    redirect(`/${locale}/login?callbackUrl=/${locale}/trips${tab === "past" ? "?tab=past" : ""}`);
  }

  const [{ data: reservations, failed }, t, tc] = await Promise.all([
    loadGuestReservations(currentUser.id),
    getTranslations({ locale, namespace: "trips" }),
    getTranslations({ locale, namespace: "common" }),
  ]);

  return (
    <AccountPage eyebrow={t("eyebrow")} title={t("pageTitle")} subtitle={t("pageSubtitle")}>
      {failed && (
        <Banner tone="danger" title={tc("dataLoadFailedTitle")} className="mb-6">
          {tc("dataLoadFailedBody")}
        </Banner>
      )}
      <TripsClient initialReservations={reservations} initialTab={tab === "past" ? "past" : "upcoming"} />
    </AccountPage>
  );
}
