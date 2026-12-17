/**
 * Links to the public guest/host site (the frontend app), for "View on site"
 * and "View public profile" buttons. The origin comes from
 * NEXT_PUBLIC_FRONTEND_URL (see .env.example); pages there are always under a
 * locale prefix (/fr/..., /ar/..., /en/...).
 */

const FALLBACK_ORIGIN = "http://localhost:3000";
const LOCALES = new Set(["en", "fr", "ar"]);

/** Public site origin without a trailing slash. */
export function publicSiteOrigin(): string {
  return (process.env.NEXT_PUBLIC_FRONTEND_URL || FALLBACK_ORIGIN).replace(/\/+$/, "");
}

function localized(path: string, locale: string): string {
  const lang = LOCALES.has(locale) ? locale : "fr";
  return `${publicSiteOrigin()}/${lang}${path}`;
}

/** Public page of a listing; trips have their own section on the site. */
export function publicListingUrl(listing: { id: string; category?: string }, locale: string): string {
  const section = listing.category === "trip" ? "trips" : "listings";
  return localized(`/${section}/${encodeURIComponent(listing.id)}`, locale);
}

/** Public profile of a person, by handle when they have one (the canonical address), else by id. */
export function publicUserUrl(user: { id: string; handle?: string | null }, locale: string): string {
  return localized(`/users/${encodeURIComponent(user.handle || user.id)}`, locale);
}

/** Only published listings can be seen on the public site; others answer "not found" there. */
export function isPubliclyVisible(status: string): boolean {
  return status === "approved" || status === "published";
}
