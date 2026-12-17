import { useSyncExternalStore } from "react";

/**
 * Links to the public guest/host site (the frontend app), for "View on site"
 * and "View public profile" buttons. Pages there are always under a locale
 * prefix (/fr/..., /ar/..., /en/...).
 *
 * Where the site lives, first match wins:
 *   1. NEXT_PUBLIC_FRONTEND_URL (set it in the hosting settings; Next.js bakes
 *      it in at build time, so redeploy after changing it);
 *   2. in a deployed admin, worked out from the admin's own address:
 *      admin.bladus.dz -> bladus.dz, bladus-admin.vercel.app -> bladus.vercel.app;
 *   3. https://bladus.dz in production, http://localhost:3000 in development.
 */

const CONFIGURED = (process.env.NEXT_PUBLIC_FRONTEND_URL || "").replace(/\/+$/, "");
const PRODUCTION_SITE = "https://bladus.dz";
const DEV_SITE = "http://localhost:3000";
const LOCALES = new Set(["en", "fr", "ar"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Address used before the page knows its own location (server render). */
function defaultOrigin(): string {
  if (CONFIGURED) return CONFIGURED;
  return process.env.NODE_ENV === "production" ? PRODUCTION_SITE : DEV_SITE;
}

/** Public site address worked out from the admin's own location; null when it cannot be told. */
export function originFromAdminLocation(protocol: string, hostname: string): string | null {
  if (LOCAL_HOSTS.has(hostname) || hostname.endsWith(".localhost")) return null;
  const [first, ...rest] = hostname.split(".");
  let site: string | null = null;
  if (first === "admin" && rest.length >= 2) site = rest.join(".");
  else if (/(^admin-|-admin$|-admin-)/.test(first)) {
    site = [first.replace(/^admin-|-admin$/, "").replace("-admin-", "-"), ...rest].join(".");
  }
  return site ? `${protocol}//${site}` : null;
}

function browserOrigin(): string {
  if (CONFIGURED) return CONFIGURED;
  const { protocol, hostname } = window.location;
  return originFromAdminLocation(protocol, hostname) ?? defaultOrigin();
}

const noSubscribe = () => () => {};

/**
 * Public site address for client components. The server render uses the
 * default; right after hydration the browser value takes over (no mismatch warning).
 */
export function usePublicSiteOrigin(): string {
  return useSyncExternalStore(noSubscribe, browserOrigin, defaultOrigin);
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
