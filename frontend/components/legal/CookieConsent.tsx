"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import { Link } from "@/navigation";
import { CONSENT_OPEN_EVENT, readConsent, saveConsent, type ConsentChoice } from "@/lib/consent";
import { LEGAL_PATHS } from "@/lib/legal";

/**
 * Cookie banner. Shown until the visitor answers, and again from "Cookie settings".
 * Refusing takes one click and looks the same as accepting; the page stays usable
 * behind it. It comes early in the page, so keyboard users reach it first.
 */
export default function CookieConsent({ initialChoice }: { initialChoice: ConsentChoice | null }) {
  const t = useTranslations("legal.consent");
  const [open, setOpen] = useState(initialChoice === null);
  const [choice, setChoice] = useState(initialChoice);
  const panel = useRef<HTMLElement>(null);
  /** The control that reopened the banner: focus goes back to it. */
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const reopen = () => {
      opener.current = document.activeElement as HTMLElement | null;
      setChoice(readConsent());
      setOpen(true);
      requestAnimationFrame(() => panel.current?.focus());
    };
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
  }, []);

  if (!open) return null;

  const answer = (next: ConsentChoice) => {
    saveConsent(next);
    setChoice(next);
    setOpen(false);
    opener.current?.focus();
    opener.current = null;
  };

  return (
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={t("title")}
      className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[60] mx-auto max-w-xl rounded-2xl bg-white p-4 shadow-e4 ring-1 ring-primary/10 focus:outline-none sm:p-5 lg:bottom-5 lg:start-5 lg:end-auto lg:mx-0"
    >
      <h2 className="text-title font-semibold text-primary-900">{t("title")}</h2>
      <p className="mt-1.5 text-meta leading-relaxed text-primary-700">
        {t("body")}{" "}
        <Link
          href={LEGAL_PATHS.cookies}
          className="rounded font-semibold text-primary-900 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
        >
          {t("policy")}
        </Link>
      </p>
      {choice && (
        <p className="mt-2 text-meta font-semibold text-primary-800">
          {choice === "all" ? t("currentAll") : t("currentNecessary")}
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Button variant="secondary" size="md" fullWidth onClick={() => answer("necessary")}>
          {t("refuse")}
        </Button>
        <Button variant="secondary" size="md" fullWidth onClick={() => answer("all")}>
          {t("accept")}
        </Button>
      </div>
    </section>
  );
}

/** Opens the banner again so the answer can be changed at any time. */
export function CookieSettingsButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(CONSENT_OPEN_EVENT))}>
      {children}
    </button>
  );
}
