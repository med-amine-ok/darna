"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/navigation";
import { LEGAL_PATHS } from "@/lib/legal";
import type { LegalDocId } from "@/content/legal/types";

/**
 * One sentence that links to the legal texts, placed next to the button it is about.
 * Links open in a new tab so a half-filled form is never lost.
 */
export default function LegalText({ id }: { id: "signup" | "google" | "booking" | "host" | "contact" }) {
  const t = useTranslations("legal.notice");
  const link = (doc: LegalDocId) =>
    function LegalLink(chunks: React.ReactNode) {
      return (
        <Link
          href={LEGAL_PATHS[doc]}
          target="_blank"
          rel="noopener"
          onClick={(e) => e.stopPropagation()}
          className="rounded font-semibold text-primary-900 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
        >
          {chunks}
          <span className="sr-only"> ({t("newTab")})</span>
        </Link>
      );
    };
  return <>{t.rich(id, { terms: link("terms"), privacy: link("privacy"), refunds: link("refunds") })}</>;
}
