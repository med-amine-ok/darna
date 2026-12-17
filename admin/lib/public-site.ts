/**
 * Links to the public guest/host site (the frontend app), for every
 * "View on site" and "View public profile" button. Pages there are always
 * under a locale prefix (/fr/..., /ar/..., /en/...).
 *
 * The site is https://bladus-sdz.vercel.app, also when the admin runs on a
 * developer machine. NEXT_PUBLIC_FRONTEND_URL overrides it (for example after
 * a move to bladus.dz); Next.js bakes it in at build time, so redeploy after changing it.
 */

export const PUBLIC_SITE_ORIGIN = (process.env.NEXT_PUBLIC_FRONTEND_URL || "https://bladus-sdz.vercel.app").replace(/\/+$/, "");
const LOCALES = new Set(["en", "fr", "ar"]);

/** Public site address for client components (kept as a hook so a runtime source can replace it later). */
export function usePublicSiteOrigin(): string {
  return PUBLIC_SITE_ORIGIN;
}

function localized(origin: string, path: string, locale: string): string {
  const lang = LOCALES.has(locale) ? locale : "fr";
  return `${origin}/${lang}${path}`;
}

/** Public page of a listing; trips have their own section on the site. */
export function publicListingUrl(origin: string, listing: { id: string; category?: string }, locale: string): string {
  const section = listing.category === "trip" ? "trips" : "listings";
  return localized(origin, `/${section}/${encodeURIComponent(listing.id)}`, locale);
}

/** Public profile of a person, by handle when they have one (the canonical address), else by id. */
export function publicUserUrl(origin: string, user: { id: string; handle?: string | null }, locale: string): string {
  return localized(origin, `/users/${encodeURIComponent(user.handle || user.id)}`, locale);
}

/** Only published listings can be seen on the public site; others answer "not found" there. */
export function isPubliclyVisible(status: string): boolean {
  return status === "approved" || status === "published";
}
