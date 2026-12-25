"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { getReviewableStayAction } from "@/app/actions/reviews";
import { Button } from "@/components/ui";
import ReviewDialog from "./ReviewDialog";

/** On a listing page: invites the guest whose stay here is over to review it. Everyone else sees nothing. */
export default function ListingReviewPrompt({ listingId, title }: { listingId: string; title: string }) {
  const t = useTranslations("trips.review");
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    let live = true;
    getReviewableStayAction(listingId)
      .then((result) => {
        if (live && result.ok) setBookingId(result.data);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [listingId]);

  if (!bookingId) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-secondary-50 p-5">
      <p className="text-body font-semibold text-primary-900">{t("listingPrompt")}</p>
      <Button size="sm" aria-haspopup="dialog" onClick={() => setIsOpen(true)}>
        {t("button")}
      </Button>
      <ReviewDialog
        bookingId={isOpen ? bookingId : null}
        title={title}
        onClose={() => setIsOpen(false)}
        onSent={() => {
          setIsOpen(false);
          setBookingId(null);
        }}
      />
    </div>
  );
}
