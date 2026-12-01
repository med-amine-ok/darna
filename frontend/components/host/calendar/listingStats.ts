import type { DateAvailabilityOverride, Listing, Reservation } from "@/types";

/** Statuses that hold nights on the calendar. */
const OCCUPYING = new Set(["confirmed", "pending", "completed"]);
/** Statuses whose money counts as earned or due. */
const EARNING = new Set(["confirmed", "completed"]);

export type DayState = "booked" | "blocked" | "free";

export interface ListingCalendarStats {
  /** Days in the month that is measured. */
  daysInMonth: number;
  /** Nights of the month held by a booking. */
  bookedNights: number;
  /** Nights of the month blocked by the host. */
  blockedNights: number;
  /** Booked nights / nights that could be sold (0 to 100). */
  occupancy: number;
  /** Money of the month's nights (confirmed and completed bookings), prorated per night. */
  revenue: number;
  /** Bookings that start today or later (confirmed or waiting). */
  upcomingCount: number;
  /** Requests waiting for the host's answer. */
  pendingCount: number;
  /** Next arrival, YYYY-MM-DD, or null. */
  nextCheckIn: string | null;
  /** Nights of the month with a custom price. */
  customPriceNights: number;
  /** Base price of the listing. */
  basePrice: number;
  /** State of each of the next `stripDays` days, starting today. */
  strip: { key: string; state: DayState }[];
}

/** Local YYYY-MM-DD of a date. */
export function dayKeyOf(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Night keys of a stay: from the arrival day up to, not including, the departure day. */
function nightKeys(start: string, end: string): string[] {
  const keys: string[] = [];
  const from = new Date(`${start.slice(0, 10)}T00:00:00`);
  const to = new Date(`${end.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return keys;
  // Same-day bookings (experiences, vehicles by the day) still hold their day.
  const last = to > from ? to : new Date(from.getTime() + 86_400_000);
  for (let d = new Date(from); d < last; d.setDate(d.getDate() + 1)) keys.push(dayKeyOf(d));
  return keys;
}

/**
 * Calendar figures of one listing for the month of `month`, plus a day strip from `today`.
 * Hotels and hostels count a night as booked when any of their units is booked.
 */
export function computeListingStats(
  listing: Listing,
  reservations: Reservation[],
  overrides: DateAvailabilityOverride[],
  month: Date,
  today: Date = new Date(),
  stripDays = 30,
): ListingCalendarStats {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const monthKeys = new Set(Array.from({ length: daysInMonth }, (_, i) => dayKeyOf(new Date(first.getFullYear(), first.getMonth(), i + 1))));
  const todayKey = dayKeyOf(today);

  const mine = reservations.filter((r) => r.listingId === listing.id);
  const booked = new Set<string>();
  let revenue = 0;
  let upcomingCount = 0;
  let pendingCount = 0;
  let nextCheckIn: string | null = null;

  for (const r of mine) {
    if (r.status === "pending") pendingCount += 1;
    if (!OCCUPYING.has(r.status)) continue;
    const nights = nightKeys(r.startDate, r.endDate);
    nights.forEach((k) => booked.add(k));
    const start = r.startDate.slice(0, 10);
    if (start >= todayKey && (r.status === "confirmed" || r.status === "pending")) {
      upcomingCount += 1;
      if (!nextCheckIn || start < nextCheckIn) nextCheckIn = start;
    }
    if (EARNING.has(r.status) && nights.length) {
      const inMonth = nights.filter((k) => monthKeys.has(k)).length;
      const amount = r.subtotal ?? r.totalPrice ?? 0;
      revenue += (amount * inMonth) / nights.length;
    }
  }

  const blocked = new Set<string>();
  let customPriceNights = 0;
  for (const o of overrides) {
    if (o.listingId !== listing.id) continue;
    // Hotels: a night is blocked for the listing only when blocked without a room type (whole property).
    if (o.isBlocked && !o.roomTypeId) blocked.add(o.date);
    if (o.customPrice != null && monthKeys.has(o.date)) customPriceNights += 1;
  }

  let bookedNights = 0;
  let blockedNights = 0;
  monthKeys.forEach((k) => {
    if (booked.has(k)) bookedNights += 1;
    else if (blocked.has(k)) blockedNights += 1;
  });
  const sellable = daysInMonth - blockedNights;
  const occupancy = sellable > 0 ? Math.round((bookedNights / sellable) * 100) : 0;

  const strip = Array.from({ length: stripDays }, (_, i) => {
    const key = dayKeyOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i));
    const state: DayState = booked.has(key) ? "booked" : blocked.has(key) ? "blocked" : "free";
    return { key, state };
  });

  return {
    daysInMonth,
    bookedNights,
    blockedNights,
    occupancy,
    revenue: Math.round(revenue),
    upcomingCount,
    pendingCount,
    nextCheckIn,
    customPriceNights,
    basePrice: listing.price,
    strip,
  };
}
