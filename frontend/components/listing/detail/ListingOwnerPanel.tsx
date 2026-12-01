"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { useRouter } from "@/navigation";
import { Button } from "@/components/ui";
import { BrandBookingsIcon, BrandCalendarIcon, BrandEditIcon, BrandKeyIcon } from "@/components/icons";
import { switchWorkspaceAction } from "@/app/actions/organizations";

/** The host workspace that owns the listing, as seen by the viewer (built server-side). */
export interface ListingOwnership {
  /** Host account (solo or organisation) that offers the listing. */
  hostAccountId: string;
  /** True when that workspace is the viewer's active one; else it is switched to before opening host pages. */
  isActiveWorkspace: boolean;
  /** Organisation name when the listing belongs to an organisation the viewer is a member of. */
  organizationName?: string | null;
}

interface ListingOwnerPanelProps {
  listingId: string;
  ownership: ListingOwnership;
}

/**
 * Shown to the host (or a team member of the organisation) on their own
 * listing page, instead of the booking card and the mobile booking bar:
 * nobody books their own offer (the backend refuses it with own_listing).
 * Links go to host mode, switching to the listing's workspace first when needed.
 */
export default function ListingOwnerPanel({ listingId, ownership }: ListingOwnerPanelProps) {
  const t = useTranslations("listing.owner");
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  const go = async (key: string, path: string) => {
    if (busy) return;
    setBusy(key);
    try {
      if (!ownership.isActiveWorkspace) {
        const switched = await switchWorkspaceAction(ownership.hostAccountId);
        if (!switched.ok) {
          toast.error(t("switchFailed"));
          return;
        }
      }
      router.push(path);
    } catch {
      toast.error(t("switchFailed"));
    } finally {
      setBusy(null);
    }
  };

  const query = `?listing=${encodeURIComponent(listingId)}`;
  const actions = [
    { key: "edit", label: t("edit"), path: `/host/listings${query}`, icon: <BrandEditIcon size={16} /> },
    { key: "calendar", label: t("calendar"), path: `/host/calendar${query}`, icon: <BrandCalendarIcon size={16} /> },
    { key: "bookings", label: t("bookings"), path: `/host/bookings${query}`, icon: <BrandBookingsIcon size={16} /> },
  ];
  const body = ownership.organizationName ? t("bodyOrg", { name: ownership.organizationName }) : t("body");

  return (
    <>
      {/* Desktop: in place of the sticky booking card */}
      <aside
        aria-labelledby={`owner-panel-${listingId}`}
        className="hidden lg:block sticky top-28 w-full max-w-sm ms-auto bg-white rounded-3xl p-7 shadow-e3 space-y-5"
      >
        <div className="flex items-start gap-3">
          <span className="grid place-items-center w-10 h-10 shrink-0 rounded-full bg-secondary-50 text-secondary-700" aria-hidden="true">
            <BrandKeyIcon size={20} />
          </span>
          <div className="min-w-0">
            <h2 id={`owner-panel-${listingId}`} className="font-serif text-title text-primary-900">
              {t("title")}
            </h2>
            <p className="mt-1 text-body text-primary-600">{body}</p>
          </div>
        </div>
        <div className="space-y-2.5">
          {actions.map((action, index) => (
            <Button
              key={action.key}
              fullWidth
              variant={index === 0 ? "primary" : "secondary"}
              leadingIcon={action.icon}
              loading={busy === action.key}
              onClick={() => go(action.key, action.path)}
            >
              {action.label}
            </Button>
          ))}
        </div>
        {!ownership.isActiveWorkspace && <p className="text-meta text-primary-500">{t("switchHint")}</p>}
      </aside>

      {/* Phones and tablets: in place of the booking bar */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-50 glass border-t border-primary/[0.08] shadow-e4 px-4 sm:px-6 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-3xl flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-semibold text-body text-primary-900 truncate">{t("title")}</p>
            <p className="text-meta text-primary-600 truncate">{t("mobileHint")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              size="md"
              variant="secondary"
              loading={busy === "calendar"}
              onClick={() => go("calendar", actions[1].path)}
              aria-label={t("calendar")}
            >
              <BrandCalendarIcon size={18} />
            </Button>
            <Button size="md" loading={busy === "edit"} onClick={() => go("edit", actions[0].path)}>
              {t("manage")}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
