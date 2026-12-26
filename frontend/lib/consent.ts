/**
 * The visitor's answer to the cookie banner.
 *
 * "necessary": only what the site needs to work. "all": also the page speed
 * measurement (components/WebVitals.tsx). No answer counts as a refusal.
 * Anything optional added later must check readConsent() === "all" before it runs,
 * and be described in content/legal/<locale>.ts.
 */
export const CONSENT_COOKIE = "bladus_consent";
/** 6 months, then the question is asked again. */
const CONSENT_MAX_AGE_SECONDS = 60 * 60 * 24 * 182;

/** Opens the banner again (footer link, button on the cookie page). */
export const CONSENT_OPEN_EVENT = "bladus:cookie-settings";

export type ConsentChoice = "all" | "necessary";

export function parseConsent(value: string | undefined | null): ConsentChoice | null {
  return value === "all" || value === "necessary" ? value : null;
}

/** Browser only: the current answer, or null. */
export function readConsent(): ConsentChoice | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${CONSENT_COOKIE}=([^;]*)`));
  return parseConsent(match?.[1]);
}

/** Browser only: remember the answer. */
export function saveConsent(choice: ConsentChoice): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CONSENT_COOKIE}=${choice}; Path=/; Max-Age=${CONSENT_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}
