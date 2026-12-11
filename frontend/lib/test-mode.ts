/**
 * Test mode: shows the one-click demo accounts in the sign-in dialog of a
 * production build, so a demo site on seeded data is easy to try.
 *
 * OFF unless NEXT_PUBLIC_BLADUS_TEST_MODE=1 is set at build time. Development
 * builds show the demo accounts anyway.
 *
 * It changes nothing else: a production build always needs DARNA_SESSION_SECRET,
 * always marks the session cookie Secure, and always checks that sign-in requests
 * come from this site (security audit, 2026-12-11).
 *
 * Safe to import from client and server code (NEXT_PUBLIC_ is inlined at build).
 */
export const TEST_MODE = process.env.NEXT_PUBLIC_BLADUS_TEST_MODE === "1";
