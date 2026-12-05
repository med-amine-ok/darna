"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { BrandAlertCircleIcon } from "@/components/icons";
import { Button, Dialog, DialogFooter } from "@/components/ui";

/** Links that start something new in the host space (listing, property, experience, trip). */
const CREATE_LINK = /\/host\/(listings|agency\/trips)\/new(\/|\?|#|$)/;

/** True when an admin froze this host account (the API refuses every change too). */
export function isHostBlocked(status: string | null | undefined): boolean {
  return status === "suspended" || status === "banned";
}

/**
 * Mounted once in the host layout. While the active host account is
 * suspended or banned, a click on any "create" link (navbar, bottom nav,
 * empty states, listing page buttons) is stopped and an error dialog
 * explains why, instead of opening a wizard the API would refuse.
 * Renders nothing for an account in good standing.
 */
export default function HostBlockedGuard({ status, hostType }: { status: string; hostType?: string | null }) {
  const t = useTranslations("hostOnboarding.notice");
  const [open, setOpen] = useState(false);
  const blocked = isHostBlocked(status);

  useEffect(() => {
    if (!blocked) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const link = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || !CREATE_LINK.test(link.getAttribute("href") || "")) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(true);
    };
    // Capture phase: runs before Next.js Link starts the navigation.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [blocked]);

  if (!blocked) return null;
  const kind = status === "banned" ? "banned" : "suspended";
  const solo = hostType === "individual";

  return (
    <Dialog
      isOpen={open}
      onClose={() => setOpen(false)}
      size="sm"
      title={
        <span className="flex items-center gap-2 text-accent-900">
          <BrandAlertCircleIcon size={20} aria-hidden="true" />
          {t(`${kind}.title`)}
        </span>
      }
      description={t("blockedDialog.body")}
    >
      <p className="text-body text-primary/80">{t(`${kind}.${solo ? "bodySolo" : "bodyOrg"}`)}</p>
      <DialogFooter>
        <Button href="/help" variant="ghost" size="md" onClick={() => setOpen(false)}>
          {t("blockedDialog.contact")}
        </Button>
        <Button size="md" onClick={() => setOpen(false)}>
          {t("blockedDialog.close")}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
