import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import type { Metadata } from "next";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { localeAlternates, OG_IMAGE, OG_LOCALE } from "@/lib/site";
import { locales, Locale } from "@/i18n";
import { getSessionUser } from "@/lib/server/session";
import ToastContainerBar from "@/components/ToastContainerBar";
import AppLayoutShell from "@/components/layout/AppLayoutShell";
import LazyModals from "@/components/layout/LazyModals";
import MotionProvider from "@/components/motion/MotionProvider";
import { fontVariables } from "@/lib/fonts";
import { GLOBAL_NAMESPACES, pickMessages } from "@/components/i18n/ScopedIntlProvider";
import { TopProgressBar } from "@/components/ui/Loader";
import CookieConsent from "@/components/legal/CookieConsent";
import { CONSENT_COOKIE, parseConsent } from "@/lib/consent";
import WebVitals from "@/components/WebVitals";

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;

  const {
    locale
  } = params;

  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    title: { default: t("title"), template: t("titleTemplate") },
    description: t("description"),
    alternates: localeAlternates(locale, ""),
    openGraph: {
      title: t("ogTitle"),
      description: t("description"),
      siteName: "BLADUS",
      locale: OG_LOCALE[locale] ?? "en_US",
      type: "website",
      images: [OG_IMAGE],
    },
    twitter: { card: "summary_large_image" },
  };
}

interface LocaleLayoutProps {
  children: React.ReactNode;
  params: Promise<{
    locale: string;
  }>;
}

// Every page shows who is signed in (menu, favourites) and reads live data from
// the API, so nothing is built in advance: each request renders fresh.
// (Without this, "next build" tried to pre-build pages and failed on them.)
export const dynamic = "force-dynamic";

export default async function LocaleLayout(props: LocaleLayoutProps) {
  const params = await props.params;

  const {
    locale
  } = params;

  const {
    children
  } = props;

  if (!locales.includes(locale as Locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const messages = await getMessages();
  const t = await getTranslations({ locale, namespace: "meta" });
  // A backend outage shows the site signed out instead of an error page.
  const currentUser = await getSessionUser().catch(() => null);
  // Read on the server so the banner never flashes for people who already answered.
  const consent = parseConsent((await cookies()).get(CONSENT_COOKIE)?.value);
  const dir = locale === "ar" ? "rtl" : "ltr";

  return (
    // font-sans / font-serif resolve to the Arabic faces under dir="rtl" (styles/globals.css).
    <html lang={locale} dir={dir} className={`${fontVariables} font-sans h-full`}>
      <body className="min-h-[100dvh] flex flex-col bg-darnaBg text-primary-800 antialiased font-sans selection:bg-accent-200 selection:text-primary-900">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-[200] focus:px-4 focus:py-2 focus:rounded-full focus:bg-primary focus:text-white focus:shadow-darna-lg"
        >
          {t("skipToContent")}
        </a>
        <WebVitals />
        <NextIntlClientProvider locale={locale} messages={pickMessages(messages, GLOBAL_NAMESPACES)}>
          <MotionProvider>
          <CookieConsent initialChoice={consent} />
          <TopProgressBar />
          <ToastContainerBar />
          <LazyModals />

          <AppLayoutShell currentUser={currentUser}>
            {children}
          </AppLayoutShell>
          </MotionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
