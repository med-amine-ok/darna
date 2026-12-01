"use client";

import React, { useMemo } from "react";
import Image from "next/image";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/navigation";
import type { DateAvailabilityOverride, Listing, Reservation } from "@/types";
import { Badge, Banner, Button, Card, KitEmptyState, cn, focusRing } from "@/components/ui";
import {
  BrandArrowRightIcon,
  BrandBookingsIcon,
  BrandCalendarIcon,
  BrandCashIcon,
  BrandChartIcon,
  BrandClockIcon,
  BrandLockIcon,
} from "@/components/icons";
import { formatDzd } from "@/lib/currency";
import { computeListingStats, type DayState, type ListingCalendarStats } from "./listingStats";

const FALLBACK_IMAGE = "https://images.unsplash.com/photo-1580587771525-78b9dba3b914";

const STRIP_COLORS: Record<DayState, string> = {
  booked: "bg-secondary-600",
  blocked: "bg-primary-300",
  free: "bg-tertiary-200",
};

interface OverviewProps {
  hostListings: Listing[];
  reservations: Reservation[];
  overrides: DateAvailabilityOverride[];
  loadFailed?: boolean;
}

/** One figure of a stats grid: label, value and optional hint. */
function Stat({ icon, label, value, hint }: { icon: React.ReactNode; label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-darnaBg-300/50 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-meta text-primary-600">
        <span className="shrink-0 text-primary-500" aria-hidden="true">{icon}</span>
        <span className="truncate">{label}</span>
      </p>
      <p className="mt-1 truncate text-base font-semibold tabular-nums text-primary-900">{value}</p>
      {hint && <p className="truncate text-[11px] text-primary-500">{hint}</p>}
    </div>
  );
}

/** Next 30 days as small coloured cells (booked, blocked, free), with a legend. */
export function AvailabilityStrip({ stats }: { stats: ListingCalendarStats }) {
  const t = useTranslations("hostCalendar.overview");
  const format = useFormatter();
  return (
    <div>
      <p className="mb-1.5 text-meta text-primary-600">{t("next30")}</p>
      <ol className="grid grid-cols-[repeat(30,minmax(0,1fr))] gap-[3px]" aria-label={t("next30")}>
        {stats.strip.map((d) => (
          <li
            key={d.key}
            title={`${format.dateTime(new Date(`${d.key}T00:00:00`), { day: "numeric", month: "short" })}: ${t(`state.${d.state}`)}`}
            className={cn("h-5 rounded-[3px]", STRIP_COLORS[d.state])}
          >
            <span className="sr-only">
              {format.dateTime(new Date(`${d.key}T00:00:00`), { day: "numeric", month: "short" })}: {t(`state.${d.state}`)}
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-primary-600" aria-hidden="true">
        {(["booked", "blocked", "free"] as DayState[]).map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className={cn("h-2.5 w-2.5 rounded-sm", STRIP_COLORS[s])} />
            {t(`state.${s}`)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The month figures of one listing, shared by the overview cards and the listing calendar header. */
export function ListingStatsGrid({ stats, className }: { stats: ListingCalendarStats; className?: string }) {
  const t = useTranslations("hostCalendar.overview");
  const locale = useLocale();
  const format = useFormatter();
  const next = stats.nextCheckIn
    ? format.dateTime(new Date(`${stats.nextCheckIn}T00:00:00`), { day: "numeric", month: "short" })
    : t("none");
  return (
    <div className={cn("grid grid-cols-2 gap-2", className)}>
      <Stat icon={<BrandChartIcon size={14} />} label={t("occupancy")} value={`${stats.occupancy}%`} hint={t("nightsOf", { booked: stats.bookedNights, total: stats.daysInMonth })} />
      <Stat icon={<BrandCashIcon size={14} />} label={t("revenue")} value={formatDzd(stats.revenue, locale)} />
      <Stat icon={<BrandBookingsIcon size={14} />} label={t("upcoming")} value={stats.upcomingCount} hint={stats.pendingCount ? t("pending", { count: stats.pendingCount }) : undefined} />
      <Stat icon={<BrandClockIcon size={14} />} label={t("nextCheckIn")} value={next} />
      <Stat icon={<BrandLockIcon size={14} />} label={t("blocked")} value={t("nights", { count: stats.blockedNights })} />
      <Stat icon={<BrandCalendarIcon size={14} />} label={t("basePrice")} value={formatDzd(stats.basePrice, locale)} hint={stats.customPriceNights ? t("customNights", { count: stats.customPriceNights }) : undefined} />
    </div>
  );
}

/**
 * Host calendar home: one card per listing with this month's figures and the next 30 days,
 * each opening that listing's own calendar (/host/calendar?listing=<id>).
 */
export default function HostCalendarOverview({ hostListings, reservations, overrides, loadFailed = false }: OverviewProps) {
  const t = useTranslations("hostCalendar");
  const tCommon = useTranslations("common");
  const format = useFormatter();
  const month = useMemo(() => new Date(), []);

  const cards = useMemo(
    () => hostListings.map((listing) => ({ listing, stats: computeListingStats(listing, reservations, overrides, month) })),
    [hostListings, reservations, overrides, month],
  );

  const totals = useMemo(() => {
    const booked = cards.reduce((s, c) => s + c.stats.bookedNights, 0);
    const sellable = cards.reduce((s, c) => s + c.stats.daysInMonth - c.stats.blockedNights, 0);
    return {
      occupancy: sellable ? Math.round((booked / sellable) * 100) : 0,
      revenue: cards.reduce((s, c) => s + c.stats.revenue, 0),
      upcoming: cards.reduce((s, c) => s + c.stats.upcomingCount, 0),
      pending: cards.reduce((s, c) => s + c.stats.pendingCount, 0),
    };
  }, [cards]);
  const locale = useLocale();

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      {loadFailed && (
        <Banner tone="danger" title={tCommon("dataLoadFailedTitle")} className="mb-6">
          {tCommon("dataLoadFailedBody")}
        </Banner>
      )}
      <header className="mb-6">
        <p className="text-eyebrow uppercase text-secondary-700">{t("eyebrow")}</p>
        <h1 className="mt-2 text-balance font-serif text-display-md text-primary-900">{t("overview.title")}</h1>
        <p className="mt-2 max-w-2xl text-pretty text-body text-primary-600">
          {t("overview.subtitle", { month: format.dateTime(month, { month: "long", year: "numeric" }) })}
        </p>
      </header>

      {cards.length === 0 ? (
        <KitEmptyState variant="calendar" title={t("empty.title")} description={t("empty.body")} action={<Button href="/host/listings/new">{t("empty.cta")}</Button>} />
      ) : (
        <>
          <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: t("overview.totalOccupancy"), value: `${totals.occupancy}%` },
              { label: t("overview.totalRevenue"), value: formatDzd(totals.revenue, locale) },
              { label: t("overview.upcoming"), value: String(totals.upcoming) },
              { label: t("overview.pendingRequests"), value: String(totals.pending) },
            ].map((s) => (
              <Card key={s.label} padding="sm">
                <dt className="text-meta text-primary-600">{s.label}</dt>
                <dd className="mt-1 text-heading font-semibold tabular-nums text-primary-900">{s.value}</dd>
              </Card>
            ))}
          </dl>

          <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {cards.map(({ listing, stats }) => (
              <li key={listing.id}>
                <Card padding="none" className="flex h-full flex-col overflow-hidden">
                  <div className="flex items-center gap-3 p-4 pb-3">
                    <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-tertiary-100">
                      <Image src={listing.imageSrc?.[0] || FALLBACK_IMAGE} alt="" fill sizes="56px" className="object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-sm font-semibold text-primary-900">{listing.title}</h2>
                      <p className="truncate text-meta text-primary-600">{listing.city}</p>
                    </div>
                    {listing.status !== "active" && (
                      <Badge tone={listing.status === "draft" ? "sand" : "warning"} size="sm">
                        {t(`overview.status.${listing.status}`)}
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-4 px-4 pb-4">
                    <ListingStatsGrid stats={stats} />
                    <AvailabilityStrip stats={stats} />
                  </div>
                  <Link
                    href={`/host/calendar?listing=${encodeURIComponent(listing.id)}`}
                    className={cn(
                      "flex items-center justify-between border-t border-primary/[0.08] px-4 py-3 text-sm font-semibold text-primary-800 transition-colors duration-fast hover:bg-primary/[0.04]",
                      focusRing,
                    )}
                    aria-label={t("overview.openAria", { title: listing.title })}
                  >
                    {t("overview.open")}
                    <BrandArrowRightIcon size={16} className="rtl:rotate-180" aria-hidden="true" />
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
