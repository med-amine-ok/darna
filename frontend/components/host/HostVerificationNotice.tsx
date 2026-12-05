"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { BrandAlertCircleIcon, BrandClockIcon, BrandShieldIcon } from "@/components/icons";
import { Button, cn } from "@/components/ui";

/**
 * Where a host account stands with the BLADUS team, shown on the host space
 * while it is not approved: pending review, changes requested or rejected
 * (with the admin's reason and a resubmit button), suspended or banned. Solo hosts
 * cannot create listings before approval; organisations can prepare drafts.
 * Renders nothing for an approved account.
 */
export default function HostVerificationNotice({
  status,
  note,
  hostType,
  className,
}: {
  status: string;
  note?: string | null;
  hostType: string;
  className?: string;
}) {
  const t = useTranslations("hostOnboarding.notice");
  if (!status || status === "approved") return null;
  const solo = hostType === "individual";
  const kind =
    status === "rejected"
      ? "rejected"
      : status === "changes_requested"
        ? "changes"
        : status === "banned"
          ? "banned"
          : status === "suspended"
            ? "suspended"
            : status === "applied"
              ? "applied"
              : "review";
  const tone =
    kind === "rejected" || kind === "suspended" || kind === "banned"
      ? "bg-accent-50 text-accent-900"
      : kind === "changes" || kind === "applied"
        ? "bg-amber-50 text-amber-900"
        : "bg-secondary-50 text-secondary-900";
  const Icon = kind === "review" ? BrandClockIcon : kind === "rejected" || kind === "suspended" || kind === "banned" ? BrandAlertCircleIcon : BrandShieldIcon;
  // Solo hosts fix their identity in the application; organisations their organisation settings.
  const resubmitHref = solo ? "/become-a-host/individual" : "/host/agency/settings";
  const showAction = kind === "rejected" || kind === "changes" || (kind === "applied" && solo);

  return (
    <section
      role="status"
      aria-live="polite"
      className={cn("flex flex-col gap-4 rounded-3xl p-5 shadow-e1 sm:flex-row sm:items-start sm:p-6", tone, className)}
    >
      <span aria-hidden="true" className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/70">
        <Icon size={20} />
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <h2 className="text-title font-semibold">{t(`${kind}.title`)}</h2>
        <p className="text-body opacity-90">{t(`${kind}.${solo ? "bodySolo" : "bodyOrg"}`)}</p>
        {(kind === "rejected" || kind === "changes") && (
          <p className="rounded-xl bg-white/70 px-3 py-2 text-body">
            <span className="font-semibold">{t("reason")} </span>
            {note?.trim() || t("noReason")}
          </p>
        )}
      </div>
      {showAction && (
        <Button href={resubmitHref} size="md" className="shrink-0">
          {kind === "applied" ? t("continue") : t("resubmit")}
        </Button>
      )}
    </section>
  );
}
