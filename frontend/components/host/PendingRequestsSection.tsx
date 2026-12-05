"use client";

import React, { useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { toast } from "react-toastify";
import type { Reservation } from "@/types";
import { respondToReservationAction } from "@/app/actions/bookings";
import { formatDzd } from "@/lib/currency";
import { formatDateRange } from "@/lib/booking/dates";
import { useActionError } from "@/hook/useActionError";
import { Button, Card } from "@/components/ui";
import { BrandCheckIcon, BrandChevronRightIcon, BrandClockIcon, BrandCloseIcon } from "@/components/icons";

interface PendingRequestsSectionProps {
  /** The workspace's bookings; only the pending ones (requests to book) are shown. */
  reservations: Reservation[];
  /** Called with the updated booking once the host accepted it. */
  onAccepted: (updated: Reservation) => void;
  className?: string;
}

/**
 * "A guest is waiting for your answer": one card per request to book, with
 * dates, guests, payout and the answer deadline. Accepting happens here;
 * declining needs a reason, which the bookings page asks for. Renders
 * nothing when no request waits.
 */
export default function PendingRequestsSection({ reservations, onAccepted, className }: PendingRequestsSectionProps) {
  const t = useTranslations("hostToday");
  const tHost = useTranslations("host");
  const locale = useLocale();
  const format = useFormatter();
  const errorText = useActionError();
  const [processing, setProcessing] = useState<string | null>(null);

  const requests = reservations
    .filter((r) => r.status === "pending")
    .sort((a, b) => (a.expiresAt ?? a.startDate).localeCompare(b.expiresAt ?? b.startDate));
  if (requests.length === 0) return null;

  const accept = async (req: Reservation) => {
    setProcessing(req.id);
    try {
      const result = await respondToReservationAction(req.id, "confirm");
      if (!result.ok) {
        toast.error(errorText(result));
        return;
      }
      onAccepted({ ...req, ...result.data, listing: req.listing });
      toast.success(t("toast.accepted"));
    } catch {
      toast.error(t("toast.updateFailed"));
    } finally {
      setProcessing(null);
    }
  };

  const deadline = (iso?: string) => {
    const d = iso ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime())
      ? format.dateTime(d, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
      : null;
  };

  return (
    <section aria-labelledby="host-pending-requests" className={className}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full rounded-full bg-amber-500 opacity-60 motion-safe:animate-ping" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-600" />
          </span>
          <h2 id="host-pending-requests" className="text-title text-primary-900">
            {t("pendingTitle", { count: requests.length })}
          </h2>
        </div>
        <Button
          size="sm"
          variant="tertiary"
          href="/host/bookings"
          trailingIcon={<BrandChevronRightIcon size={16} className="rtl:rotate-180" aria-hidden="true" />}
        >
          {t("openBookings")}
        </Button>
      </div>
      <ul className="grid gap-3 lg:grid-cols-2">
        {requests.map((req) => {
          const until = deadline(req.expiresAt);
          const guest = req.user?.name;
          return (
            <Card
              as="li"
              key={req.id}
              padding="sm"
              className="flex flex-col gap-4 ring-1 ring-amber-300/60 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800"
                >
                  <BrandClockIcon size={20} />
                </span>
                <div className="min-w-0">
                  <h3 className="truncate text-body font-semibold text-primary-900">
                    {t("requestFor", { title: req.listing?.title || req.title || "" })}
                  </h3>
                  <p className="mt-0.5 text-meta text-primary-700">
                    {guest ? t("requestFrom", { name: guest }) : t("requestFromGuest")}
                  </p>
                  <p className="mt-0.5 text-meta text-primary-600">
                    {t.rich("requestDetails", {
                      dates: formatDateRange(req.startDate, req.endDate, locale),
                      guests: req.guestsCount,
                      payout: formatDzd(req.totalPrice, locale),
                      strong: (chunks) => <strong className="font-semibold text-primary-800">{chunks}</strong>,
                    })}
                  </p>
                  {until && <p className="mt-0.5 text-meta font-semibold text-amber-800">{t("answerBefore", { date: until })}</p>}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  size="sm"
                  variant="confirm"
                  loading={processing === req.id}
                  disabled={processing !== null}
                  onClick={() => accept(req)}
                  leadingIcon={<BrandCheckIcon size={16} aria-hidden="true" />}
                >
                  {t("acceptRequest")}
                </Button>
                <Button
                  size="sm"
                  variant="tertiary"
                  className="!text-red-700 ring-1 ring-inset ring-red-200 hover:!bg-red-50"
                  disabled={processing === req.id}
                  href="/host/bookings"
                  leadingIcon={<BrandCloseIcon size={16} aria-hidden="true" />}
                >
                  {tHost("today.decline")}
                </Button>
              </div>
            </Card>
          );
        })}
      </ul>
    </section>
  );
}
