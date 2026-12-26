import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import UnsubscribeClient from "@/components/legal/UnsubscribeClient";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: "legal.unsubscribe" });
  // The address holds a personal token: never indexed, never passed on as a referrer.
  return { title: t("metaTitle"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/** Target of the link in optional emails. Works without signing in. */
export default async function UnsubscribePage(props: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await props.searchParams;
  return (
    <div className="min-h-[calc(100dvh-5rem)] bg-darnaBg px-4 py-12 sm:py-20">
      <div className="mx-auto w-full max-w-lg rounded-3xl bg-white p-8 text-center shadow-e2">
        <UnsubscribeClient token={typeof token === "string" ? token : ""} />
      </div>
    </div>
  );
}
