/**
 * Shape of the legal pages (privacy, terms, refunds, cookies).
 *
 * The texts live in content/legal/<locale>.ts and describe what the platform really does.
 * When a feature changes (a new provider, a new cookie, another refund rule), change the
 * three languages together, then raise LEGAL_VERSION in lib/legal.ts.
 *
 * Text may hold links written as [label](/path) or [label](mailto:...).
 */
export type LegalDocId = "privacy" | "terms" | "refunds" | "cookies";

export type LegalBlock = string | { list: string[] } | { table: { head: string[]; rows: string[][] } };

export interface LegalSection {
  /** Anchor, the same in every language (/terms#respect). */
  id: string;
  title: string;
  blocks: LegalBlock[];
}

export interface LegalDoc {
  title: string;
  description: string;
  intro: string;
  sections: LegalSection[];
}

export type LegalContent = Record<LegalDocId, LegalDoc>;
