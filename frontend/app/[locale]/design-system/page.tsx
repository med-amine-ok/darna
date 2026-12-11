import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import DesignSystemGallery from "./DesignSystemGallery";

/**
 * Internal component gallery for the BLADUS kit (components/ui). Development only:
 * 404s in production builds and is never indexed.
 */

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;

  const {
    locale
  } = params;

  const t = await getTranslations({ locale, namespace: "ui.gallery" });
  return {
    title: t("title"),
    robots: { index: false, follow: false, nocache: true },
  };
}

export default async function DesignSystemPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;

  const {
    locale
  } = params;

  if (process.env.NODE_ENV === "production") notFound();
  setRequestLocale(locale);
  return <DesignSystemGallery />;
}
