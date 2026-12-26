import type { LegalDocId } from "@/content/legal/types";

/**
 * Version of the Terms and the Privacy policy. Stored with each acceptance
 * (consent_record on the backend), so raise it whenever one of the texts changes in substance.
 */
export const LEGAL_VERSION = "2026-12";

/** Date shown as "last updated" on the legal pages. */
export const LEGAL_UPDATED = "2026-12-26";

export const LEGAL_PATHS: Record<LegalDocId, string> = {
  privacy: "/privacy",
  terms: "/terms",
  refunds: "/refunds",
  cookies: "/cookies",
};

export const SUPPORT_EMAIL = "support@bladus.dz";

/**
 * Official details of the company that runs BLADUS, shown in the Terms ("Who we are").
 * Empty values are left out of the page: fill them in with the real registration
 * before launch, never with a placeholder.
 */
export const COMPANY = {
  legalName: "",
  address: "",
  /** Commercial register number (RC). */
  rc: "",
  /** Tax number (NIF). */
  nif: "",
  phone: "",
};
