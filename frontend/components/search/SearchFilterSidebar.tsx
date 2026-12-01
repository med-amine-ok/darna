"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type qs from "query-string";
import { Radio, cn } from "@/components/ui";
import { formatNumber } from "@/lib/i18n/date-locale";
import { WILAYAS, findWilaya, wilayaLabel } from "@/lib/algeria";
import {
  BrandChevronDownIcon,
  BrandCloseIcon,
  BrandCompassIcon,
  BrandPinIcon,
  BrandSearchIcon,
  CategoryHotelIcon,
  CategoryHouseIcon,
  CategoryVehicleIcon,
  PremiumStarIcon,
} from "@/components/icons";
import PriceRange, { STEP, priceStats } from "./PriceRange";
import { EXPERIENCE_TYPES, TRIP_TYPES, experienceTypeLabel, tripTypeLabel } from "@/lib/catalog-types";
import {
  AMENITIES_BY_VERTICAL,
  BOARD_TYPES,
  DEPOSITS,
  DIFFICULTIES,
  DISTANCES_KM,
  DRIVER_AGES,
  DRIVER_OPTIONS,
  DURATION_BUCKETS,
  EXPERIENCE_LENGTHS,
  FILTER_PARAMS,
  HOME_TYPES,
  HOTEL_KINDS,
  ROOM_KINDS,
  TIMES_OF_DAY,
  TRIP_INCLUDED,
  VEHICLE_CLASSES,
  appliesTo,
  clearAllParams,
  countSideFilters,
  hasAmenity,
  matchesListing,
  matchesTrip,
  matchesType,
  paramsToReset,
  parseSideFilters,
  scopeFilters,
  useSearchFacets,
  verticalKey,
  type FilterGroup,
  type ListingFacet,
  type ParamGroup,
  type SideFilters,
  type TripFacet,
} from "./searchFacets";

/* ------------------------------------------------------------------ Options */

const CATEGORIES = [
  { id: "all", Icon: PremiumStarIcon },
  { id: "home", Icon: CategoryHouseIcon },
  { id: "hotel", Icon: CategoryHotelIcon },
  { id: "experience", Icon: BrandPinIcon },
  { id: "vehicle", Icon: CategoryVehicleIcon },
  { id: "trip", Icon: BrandCompassIcon },
] as const;

const RATINGS = [4.8, 4.5, 4] as const;
const SHOWN = 6;

/* ------------------------------------------------------------------ Building blocks */

/**
 * Collapsible section: a clear heading (toggles the section), the number of active
 * options, and a per-section "Reset" link when something is selected.
 */
function Section({
  title,
  active = 0,
  defaultOpen = true,
  onReset,
  children,
}: {
  title: string;
  active?: number;
  defaultOpen?: boolean;
  /** Clears this section only; the link shows when `active` > 0. */
  onReset?: () => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("filters.sidebar");
  const [open, setOpen] = useState(defaultOpen || active > 0);
  const id = useId();
  return (
    <section className="border-t border-neutral-200">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen((v) => !v)}
            className="flex w-full items-center gap-2 py-4 text-start text-[15px] font-bold leading-snug text-primary-900 cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
          >
            <span className="min-w-0 flex-1">{title}</span>
            {active > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary-800 px-1.5 text-[11px] font-bold tabular-nums text-white">
                {active}
              </span>
            )}
            <BrandChevronDownIcon
              size={16}
              aria-hidden="true"
              className={cn("shrink-0 text-neutral-600 transition-transform duration-fast ease-standard", open && "rotate-180")}
            />
          </button>
        </h3>
        {onReset && active > 0 && (
          <button
            type="button"
            onClick={onReset}
            aria-label={t("resetSection", { section: title })}
            className="shrink-0 rounded px-1 text-sm font-semibold text-accent-700 underline-offset-4 hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
          >
            {t("reset")}
          </button>
        )}
      </div>
      <div id={id} className={cn("grid transition-[grid-template-rows] duration-base ease-standard", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        {/* -mx-1 px-1: room for the outlines and focus rings of radios and checkboxes,
            which the collapse animation's overflow-hidden would otherwise cut on the edges. */}
        <div className={cn("-mx-1 min-h-0 overflow-hidden px-1", !open && "invisible")}>
          <div className="pb-5 pt-0.5">{children}</div>
        </div>
      </div>
    </section>
  );
}

/** Option label with an optional second line and its result count at the end of the row. */
function OptionLabel({ label, sub, count }: { label: React.ReactNode; sub?: React.ReactNode; count: number }) {
  const locale = useLocale();
  const t = useTranslations("filters.sidebar");
  return (
    <span className="flex w-full items-baseline justify-between gap-3">
      <span className="min-w-0">
        <span className={cn("block truncate text-sm font-medium", count === 0 ? "text-neutral-500" : "text-primary-800")}>{label}</span>
        {sub && <span className="block truncate text-meta text-neutral-600">{sub}</span>}
      </span>
      <span className="shrink-0 text-sm tabular-nums text-neutral-600">
        <span aria-hidden="true">{formatNumber(count, locale)}</span>
        <span className="sr-only">{t("optionCount", { count })}</span>
      </span>
    </span>
  );
}

/**
 * Square checkbox row: a real <input type="checkbox"> with an associated <label>, so the
 * whole row is clickable and keyboard focus shows a ring on the box.
 */
function FilterCheck({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: React.ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3 rounded-md px-1 py-1.5 transition-colors duration-fast hover:bg-neutral-50">
      <span className="relative mt-px flex h-[18px] w-[18px] shrink-0">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={onChange}
          className={cn(
            "peer absolute inset-0 m-0 h-[18px] w-[18px] cursor-pointer appearance-none rounded-[4px] border-[1.5px] border-neutral-500 bg-white",
            "transition-[background-color,border-color] duration-fast ease-standard hover:border-primary-800",
            "checked:border-primary-800 checked:bg-primary-800",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2"
          )}
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          className="pointer-events-none absolute inset-0 m-auto h-3.5 w-3.5 text-white opacity-0 peer-checked:opacity-100"
        >
          <path d="M5 12.5l4.2 4.2L19 7" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        {label}
      </label>
    </div>
  );
}

function MoreToggle({ expanded, onToggle, moreLabel }: { expanded: boolean; onToggle: () => void; moreLabel?: string }) {
  const t = useTranslations("filters.sidebar");
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="mt-2 inline-flex items-center gap-1 px-1 text-sm font-semibold text-primary-800 underline-offset-4 hover:underline cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
    >
      {expanded ? t("seeLess") : moreLabel ?? t("seeMore")}
      <BrandChevronDownIcon size={14} aria-hidden="true" className={cn("transition-transform duration-fast", expanded && "rotate-180")} />
    </button>
  );
}

interface CheckItem {
  id: string;
  label: React.ReactNode;
  sub?: React.ReactNode;
  count: number;
}

/**
 * Checkbox list; options without results are hidden unless selected (or `keepEmpty`).
 * `allOption` adds a first "All ..." row that is ticked when nothing is selected and
 * clears the group when clicked.
 */
function CheckList({
  items,
  selected,
  onToggle,
  limit = SHOWN,
  keepEmpty = false,
  allOption,
}: {
  items: CheckItem[];
  selected: string[];
  onToggle: (id: string) => void;
  limit?: number;
  keepEmpty?: boolean;
  allOption?: { label: React.ReactNode; count: number; onSelect: () => void };
}) {
  const [all, setAll] = useState(false);
  const visible = items.filter((i) => keepEmpty || i.count > 0 || selected.includes(i.id));
  const shown = all ? visible : visible.slice(0, limit);
  if (visible.length === 0) return null;
  return (
    <>
      <ul className="space-y-0.5">
        {allOption && (
          <li>
            <FilterCheck
              checked={selected.length === 0}
              onChange={() => {
                if (selected.length > 0) allOption.onSelect();
              }}
              label={<OptionLabel label={<span className="font-semibold">{allOption.label}</span>} count={allOption.count} />}
            />
          </li>
        )}
        {shown.map((i) => (
          <li key={i.id}>
            <FilterCheck
              checked={selected.includes(i.id)}
              onChange={() => onToggle(i.id)}
              label={<OptionLabel label={i.label} sub={i.sub} count={i.count} />}
            />
          </li>
        ))}
      </ul>
      {visible.length > limit && <MoreToggle expanded={all} onToggle={() => setAll((v) => !v)} />}
    </>
  );
}

/** "Any / 2+ / 3+" pills. `counts[i]` is the result count for `values[i]` (undefined = any). */
function MinPills({
  label,
  values,
  value,
  counts,
  format,
  onChange,
}: {
  label: string;
  values: (number | undefined)[];
  value?: number;
  counts: number[];
  format: (n: number) => string;
  onChange: (n?: number) => void;
}) {
  const t = useTranslations("filters.sidebar");
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {values.map((n, i) => {
        const selected = value === n;
        return (
          <button
            key={n ?? "any"}
            type="button"
            aria-pressed={selected}
            disabled={!selected && counts[i] === 0}
            onClick={() => onChange(n)}
            className={cn(
              "h-9 min-w-[2.75rem] rounded-full px-3.5 text-sm font-semibold cursor-pointer transition-[background-color,color,box-shadow] duration-fast ease-standard",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40",
              selected ? "bg-primary-800 text-white shadow-e1" : "bg-darnaBg text-primary-800 ring-1 ring-primary/[0.1] hover:ring-primary/30"
            )}
          >
            {n ? format(n) : t("any")}
          </button>
        );
      })}
    </div>
  );
}

function SubHeading({ children }: { children: React.ReactNode }) {
  return <p className="mb-2 mt-4 text-eyebrow uppercase font-semibold text-neutral-600 first:mt-0">{children}</p>;
}

/* ------------------------------------------------------------------ Sidebar */

interface SearchFilterSidebarProps {
  isTrips: boolean;
  /** Current category (`vertical` param); undefined = all. */
  vertical?: string;
  /** Results per category for this search. */
  categoryCounts?: Record<string, number>;
  onUpdate: (params: qs.StringifiableRecord) => void;
  className?: string;
  /**
   * Facets of the current results, passed straight from the search page so counts are
   * right on the first (server) render. Falls back to the shared facet store.
   */
  facets?: ListingFacet[];
  tripFacets?: TripFacet[];
  /** Inside the filter modal (phones and tablets): no card, no title row (the modal has them). */
  embedded?: boolean;
}

/**
 * Filter bar of /search (desktop sidebar, and the body of the filter modal on phones and
 * tablets). Every change applies at once (results stay on screen while the next ones
 * load); each option shows how many results it would give with the other filters kept.
 * The sections follow the vertical (searchFacets.FILTERS_BY_VERTICAL):
 * - home: type, rooms, beds, bathrooms, guests, amenities, house rules, booking options;
 * - hotel: hotel or hostel, class, room type, meals, amenities, distance to the centre;
 * - experience: type, length, time of day, languages, group and access;
 * - vehicle: category, gearbox, fuel, seats, driver, equipment, rental options, driver age, deposit;
 * - trip: type, length, departure wilaya and month, included, group, difficulty, agency.
 * Price, rating and wilaya are in every bar. Switching vertical clears the filters the
 * new bar does not show.
 */
export default function SearchFilterSidebar({ isTrips, vertical, categoryCounts, onUpdate, className, facets, tripFacets, embedded = false }: SearchFilterSidebarProps) {
  const t = useTranslations("filters.sidebar");
  const tFilters = useTranslations("filters");
  const tAmenities = useTranslations("amenities");
  const tSearch = useTranslations("search");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const storePool = useSearchFacets((s) => s.pool);
  const storeTripPool = useSearchFacets((s) => s.tripPool);
  const pool = facets ?? storePool;
  const tripPool = tripFacets ?? storeTripPool;
  const vk = verticalKey(isTrips ? "trip" : vertical);
  const shows = (g: FilterGroup) => appliesTo(vk, g);

  const filters = useMemo(() => scopeFilters(parseSideFilters((k) => searchParams?.get(k)), vk), [searchParams, vk]);
  const activeCount = countSideFilters(filters);

  /** Items that pass every filter except the `skip` groups. */
  const L = (skip: FilterGroup | FilterGroup[]) => pool.filter((f) => matchesListing(f, filters, skip));
  const T = (skip: FilterGroup | FilterGroup[]) => tripPool.filter((f) => matchesTrip(f, filters, skip));
  const by = <F,>(items: F[], test: (f: F) => boolean) => items.filter(test).length;

  const set = (patch: Record<string, string | undefined>) => onUpdate({ ...patch, selectedId: undefined });
  const toggle = (group: ParamGroup, values: (string | number)[], value: string | number) => {
    const next = values.includes(value as never) ? values.filter((v) => v !== value) : [...values, value];
    set({ [FILTER_PARAMS[group]]: next.length ? next.join(",") : undefined });
  };
  const setMin = (group: ParamGroup) => (n?: number) => set({ [FILTER_PARAMS[group]]: n !== undefined ? String(n) : undefined });
  // Pets is a count in the URL (pets coming); the toggle asks for at least one.
  const flip = (group: ParamGroup, on: boolean) => set({ [FILTER_PARAMS[group]]: on ? undefined : group === "pets" ? "1" : "true" });
  const fmt = (n: number, digits = 0) => formatNumber(n, locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const code = (n: number) => String(n).padStart(2, "0");

  /* ---------------------------------------------------------------- Wilaya */
  const [wilayaQuery, setWilayaQuery] = useState("");
  const [allWilayas, setAllWilayas] = useState(false);
  const wilayaItems = useMemo(() => {
    const base: { wilaya?: number }[] = isTrips
      ? tripPool.filter((f) => matchesTrip(f, filters, "wilayas"))
      : pool.filter((f) => matchesListing(f, filters, "wilayas"));
    const counts = new Map<number, number>();
    for (const f of base) if (f.wilaya) counts.set(f.wilaya, (counts.get(f.wilaya) ?? 0) + 1);
    return WILAYAS.map((w) => ({ w, count: counts.get(w.code) ?? 0, label: wilayaLabel(w, locale) })).sort(
      (a, b) => b.count - a.count || a.w.code - b.w.code
    );
  }, [isTrips, tripPool, pool, filters, locale]);
  const q = wilayaQuery.trim().toLowerCase();
  const wilayaMatches = q
    ? wilayaItems.filter((i) => i.label.toLowerCase().includes(q) || i.w.name.toLowerCase().includes(q) || code(i.w.code).startsWith(q))
    : wilayaItems;
  const withResults = wilayaMatches.filter((i) => i.count > 0 || filters.wilayas.includes(i.w.code));
  const wilayaShown = q || allWilayas ? wilayaMatches : withResults.slice(0, SHOWN);

  /* ---------------------------------------------------------------- Price */
  const prices = useMemo(() => (isTrips ? tripPool : pool).map((f) => f.price), [isTrips, tripPool, pool]);
  const { floor, ceil, histogram } = useMemo(() => priceStats(prices), [prices]);
  const [draft, setDraft] = useState<{ min: string; max: string }>({ min: "", max: "" });
  useEffect(() => {
    setDraft({ min: filters.minPrice ? String(filters.minPrice) : "", max: filters.maxPrice ? String(filters.maxPrice) : "" });
  }, [filters.minPrice, filters.maxPrice]);
  // Apply a moment after the last change (slider drag or typing).
  useEffect(() => {
    const min = draft.min || undefined;
    const max = draft.max || undefined;
    if (min === (filters.minPrice ? String(filters.minPrice) : undefined) && max === (filters.maxPrice ? String(filters.maxPrice) : undefined)) return;
    const timer = setTimeout(() => set({ minPrice: min, maxPrice: max }), 450);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);
  const low = Math.min(Math.max(Number(draft.min) || floor, floor), ceil);
  const high = Math.max(Math.min(Number(draft.max) || ceil, ceil), floor);
  const priceTitle = vk === "trip" || vk === "experience" ? t("pricePerPerson") : vk === "vehicle" ? t("pricePerDay") : vk === "all" ? t("price") : t("pricePerNight");

  /* ---------------------------------------------------------------- Labels */
  const languageName = (lang: string) => {
    try {
      return new Intl.DisplayNames([locale], { type: "language" }).of(lang) ?? lang;
    } catch {
      return lang;
    }
  };
  const monthFmt = new Intl.DateTimeFormat(locale === "ar" ? "ar-DZ" : locale, { month: "long" });
  const monthName = (m: number) => monthFmt.format(new Date(2026, m - 1, 1));
  const dzd = (n: number) => `${fmt(n)} DZD`;
  const agencyName = (id: string) => tripPool.find((f) => f.agencyId === id)?.agency ?? id;
  const depositLabel = (n: number) => (n === 0 ? t("noDeposit") : t("depositUpTo", { amount: dzd(n) }));

  /* ---------------------------------------------------------------- Active filter chips */
  const chips: { key: string; label: string; patch: Record<string, string | undefined> }[] = [];
  const listChips = (group: ParamGroup, values: (string | number)[], label: (v: string) => string) => {
    for (const v of values) {
      const rest = values.filter((x) => x !== v);
      chips.push({ key: `${group}:${v}`, label: label(String(v)), patch: { [FILTER_PARAMS[group]]: rest.length ? rest.join(",") : undefined } });
    }
  };
  const valueChip = (group: ParamGroup, on: unknown, label: string) => {
    if (on !== undefined && on !== false && on !== null) chips.push({ key: group, label, patch: { [FILTER_PARAMS[group]]: undefined } });
  };
  listChips("wilayas", filters.wilayas, (v) => {
    const w = findWilaya(Number(v));
    return w ? `${code(w.code)} · ${wilayaLabel(w, locale)}` : v;
  });
  if (filters.minPrice || filters.maxPrice) {
    chips.push({ key: "price", label: `${fmt(filters.minPrice ?? floor)} - ${fmt(filters.maxPrice ?? ceil)} DZD`, patch: { minPrice: undefined, maxPrice: undefined } });
  }
  listChips("types", filters.types, (v) => t(`homeTypes.${v}`));
  if (filters.minBedrooms && filters.minBedrooms > 1) valueChip("bedrooms", true, t("bedroomsAtLeast", { count: filters.minBedrooms }));
  if (filters.minBeds && filters.minBeds > 1) valueChip("beds", true, t("bedsAtLeast", { count: filters.minBeds }));
  if (filters.minBathrooms && filters.minBathrooms > 1) valueChip("bathrooms", true, t("bathroomsAtLeast", { count: filters.minBathrooms }));
  if (shows("guests") && filters.guests && filters.guests > 1) valueChip("guests", true, t("guestsAtLeast", { count: filters.guests }));
  if (shows("pets") && vk === "home") valueChip("pets", filters.pets, t("petsAllowed"));
  listChips("amenities", filters.amenities, (v) => (AMENITY_KEYS.has(v) ? tAmenities(v) : v));
  valueChip("smoking", filters.smoking, t("smokingAllowed"));
  listChips("hotelKinds", filters.hotelKinds, (v) => t(`hotelKinds.${v}`));
  valueChip("stars", filters.minStars, t("starsAtLeast", { count: filters.minStars ?? 0 }));
  listChips("roomKinds", filters.roomKinds, (v) => t(`roomKinds.${v}`));
  listChips("boards", filters.boards, (v) => t(`boards.${v}`));
  valueChip("distance", filters.maxDistance, t("distanceWithin", { km: fmt(filters.maxDistance ?? 0) }));
  listChips("expTypes", filters.expTypes, (v) => experienceTypeLabel(v, locale));
  listChips("expLengths", filters.expLengths, (v) => t(`expLength.${v}`));
  listChips("timesOfDay", filters.timesOfDay, (v) => t(`timesOfDay.${v}`));
  listChips("languages", filters.languages, languageName);
  valueChip("privateOnly", filters.privateOnly, t("privateOnly"));
  valueChip("accessible", filters.accessible, t("accessible"));
  valueChip("group", filters.minGroup, t("groupAtLeast", { count: filters.minGroup ?? 0 }));
  listChips("vehicleClasses", filters.vehicleClasses, (v) => t(`vehicleClasses.${v}`));
  listChips("transmissions", filters.transmissions, (v) => t(`transmissionTypes.${v}`));
  listChips("fuels", filters.fuels, (v) => t(`fuelTypes.${v}`));
  valueChip("seats", filters.minSeats, t("seatsAtLeast", { count: filters.minSeats ?? 0 }));
  listChips("drivers", filters.drivers, (v) => t(`drivers.${v}`));
  valueChip("unlimitedKm", filters.unlimitedKm, t("unlimitedKm"));
  valueChip("delivery", filters.delivery, t("delivery"));
  valueChip("driverAge", filters.driverAge, t("driverAgeValue", { count: filters.driverAge ?? 0 }));
  if (filters.maxDeposit !== undefined) valueChip("deposit", true, depositLabel(filters.maxDeposit));
  listChips("tripTypes", filters.tripTypes, (v) => tripTypeLabel(v, locale));
  listChips("durations", filters.durations, (v) => t(`duration.${v}`));
  listChips("months", filters.months, (v) => monthName(Number(v)));
  listChips("difficulties", filters.difficulties, (v) => t(`difficulties.${v}`));
  listChips("included", filters.included, (v) => t(`includedItems.${v}`));
  valueChip("licensedAgency", filters.licensedAgency, t("licensedAgency"));
  listChips("agencies", filters.agencies, agencyName);
  valueChip("instant", filters.instant, t("instantBook"));
  valueChip("freeCancel", filters.freeCancel, t("freeCancellation"));
  valueChip("topHost", filters.topHost, t("topHost"));
  valueChip("rating", filters.minRating, t("ratingAtLeast", { rating: fmt(filters.minRating ?? 0, 1) }));

  /** Clears every filter of the bar (search bar values such as guests stay). */
  const clearAll = () => {
    setDraft({ min: "", max: "" });
    onUpdate({ ...clearAllParams(), selectedId: undefined });
  };

  /** Per-section reset: clears the URL params of the given groups. */
  const clear = (...groups: ParamGroup[]) => () => set(Object.fromEntries(groups.map((g) => [FILTER_PARAMS[g], undefined])));
  const clearPrice = () => {
    setDraft({ min: "", max: "" });
    set({ minPrice: undefined, maxPrice: undefined });
  };

  const changeCategory = (id: string) => {
    const next = id === "all" ? undefined : id;
    setDraft({ min: "", max: "" });
    onUpdate({ ...paramsToReset(next), vertical: next, selectedId: undefined });
  };

  const nameBase = useId();
  const currentCategory = vk;
  const ratingBase: { rating: number }[] = isTrips ? T("rating") : L("rating");

  /* ---------------------------------------------------------------- Section helpers */
  /** Checkbox list of fixed ids for a list group, counting with `test`. */
  const listSection = (
    group: ParamGroup,
    title: string,
    ids: readonly string[],
    label: (id: string) => React.ReactNode,
    test: (id: string) => number,
    opts: { keepEmpty?: boolean; defaultOpen?: boolean; allOption?: { label: string; count: number } } = {}
  ) => {
    const selected = (filters[GROUP_LIST[group]] as unknown as (string | number)[]).map(String);
    return (
      <Section title={title} active={selected.length} onReset={clear(group)} defaultOpen={opts.defaultOpen ?? true}>
        <CheckList
          items={ids.map((id) => ({ id, label: label(id), count: test(id) }))}
          selected={selected}
          onToggle={(id) => toggle(group, filters[GROUP_LIST[group]] as unknown as (string | number)[], GROUP_NUMERIC.has(group) ? Number(id) : id)}
          limit={Math.max(SHOWN, ids.length <= 8 ? ids.length : SHOWN)}
          keepEmpty={opts.keepEmpty ?? true}
          allOption={opts.allOption ? { ...opts.allOption, onSelect: clear(group) } : undefined}
        />
      </Section>
    );
  };

  /** Yes/no options (checkboxes), each one its own URL flag. */
  const toggles = (title: string, items: { group: ParamGroup; on: boolean; label: string; count: number }[], defaultOpen = true) => {
    const shown = items.filter((i) => shows(i.group));
    if (shown.length === 0) return null;
    return (
      <Section title={title} active={shown.filter((i) => i.on).length} onReset={clear(...shown.map((i) => i.group))} defaultOpen={defaultOpen}>
        <ul className="space-y-0.5">
          {shown.map((o) => (
            <li key={o.group}>
              <FilterCheck checked={o.on} onChange={() => flip(o.group, o.on)} label={<OptionLabel label={o.label} count={o.count} />} />
            </li>
          ))}
        </ul>
      </Section>
    );
  };

  /** Single choice (radios) with an "any" first row; `value` undefined = any. */
  const radioSection = (
    group: ParamGroup,
    title: string,
    anyLabel: string,
    values: readonly number[],
    value: number | undefined,
    label: (n: number) => string,
    count: (n?: number) => number,
    defaultOpen = true
  ) => (
    <Section title={title} active={value !== undefined ? 1 : 0} onReset={clear(group)} defaultOpen={defaultOpen}>
      <div role="radiogroup" aria-label={title} className="space-y-0.5">
        <Radio name={`${nameBase}-${group}`} checked={value === undefined} onChange={() => setMin(group)(undefined)} label={<OptionLabel label={anyLabel} count={count()} />} />
        {values.map((n) => (
          <Radio key={n} name={`${nameBase}-${group}`} checked={value === n} onChange={() => setMin(group)(n)} label={<OptionLabel label={label(n)} count={count(n)} />} />
        ))}
      </div>
    </Section>
  );

  const pills = (group: ParamGroup, title: string, values: number[], value: number | undefined, test: (f: ListingFacet | TripFacet, n: number) => boolean, format: (n: number) => string) => {
    const base: (ListingFacet | TripFacet)[] = isTrips ? T(group) : L(group);
    const all = [undefined, ...values];
    return (
      <>
        <SubHeading>{title}</SubHeading>
        <MinPills
          label={title}
          values={all}
          value={value && value > 1 ? value : undefined}
          counts={all.map((n) => by(base, (f) => !n || test(f, n)))}
          format={format}
          onChange={setMin(group)}
        />
      </>
    );
  };

  const amenityKeys = AMENITIES_BY_VERTICAL[vk] ?? [];
  const amenitySection = shows("amenities") && amenityKeys.length > 0 && (
    <Section title={vk === "vehicle" ? t("equipment") : tFilters("amenities")} active={filters.amenities.length} onReset={clear("amenities")}>
      <CheckList
        items={amenityKeys.map((key) => ({ id: key, label: tAmenities(key), count: by(L("amenities"), (f) => hasAmenity(f, key)) }))}
        selected={filters.amenities}
        onToggle={(id) => toggle("amenities", filters.amenities, id)}
        keepEmpty
      />
    </Section>
  );

  const bookingOptions = toggles(t("bookingOptions"), [
    { group: "instant", on: filters.instant, label: t("instantBook"), count: by(L("instant"), (f) => f.instant) },
    { group: "freeCancel", on: filters.freeCancel, label: t("freeCancellation"), count: by(L("freeCancel"), (f) => f.cancellation === "flexible") },
    { group: "topHost", on: filters.topHost, label: t("topHost"), count: by(L("topHost"), (f) => f.topHost) },
  ]);

  /* ---------------------------------------------------------------- Per vertical */
  const homeSections = vk === "home" && (
    <>
      {listSection("types", tFilters("propertyType"), HOME_TYPES, (id) => t(`homeTypes.${id}`), (id) => by(L("types"), (f) => matchesType(f, id)))}
      <Section
        title={t("roomsAndBeds")}
        active={[filters.minBedrooms, filters.minBeds, filters.minBathrooms, filters.guests].filter((n) => n && n > 1).length}
        onReset={clear("bedrooms", "beds", "bathrooms", "guests")}
      >
        {pills("guests", t("guests"), [2, 4, 6, 8], filters.guests, (f, n) => (f as ListingFacet).guests >= n, (n) => t("atLeast", { count: n }))}
        {pills("bedrooms", t("bedrooms"), [2, 3, 4, 5], filters.minBedrooms, (f, n) => (f as ListingFacet).bedrooms >= n, (n) => t("atLeast", { count: n }))}
        {pills("beds", t("beds"), [2, 3, 4, 6], filters.minBeds, (f, n) => (f as ListingFacet).beds >= n, (n) => t("atLeast", { count: n }))}
        {pills("bathrooms", t("bathrooms"), [2, 3, 4], filters.minBathrooms, (f, n) => (f as ListingFacet).bathrooms >= n, (n) => t("atLeast", { count: n }))}
      </Section>
      {amenitySection}
      {toggles(t("houseRules"), [
        { group: "pets", on: Boolean(filters.pets), label: t("petsAllowed"), count: by(L("pets"), (f) => f.maxPets >= 1) },
        { group: "smoking", on: filters.smoking, label: t("smokingAllowed"), count: by(L("smoking"), (f) => f.smoking) },
      ])}
    </>
  );

  const hotelSections = vk === "hotel" && (
    <>
      {listSection("hotelKinds", t("hotelKind"), HOTEL_KINDS, (id) => t(`hotelKinds.${id}`), (id) => by(L("hotelKinds"), (f) => matchesType(f, id)))}
      {radioSection("stars", t("hotelStars"), t("anyClass"), [3, 4, 5], filters.minStars, (n) => t("starsAtLeast", { count: n }), (n) => by(L("stars"), (f) => !n || f.stars >= n))}
      {listSection("roomKinds", t("roomKind"), ROOM_KINDS, (id) => t(`roomKinds.${id}`), (id) => by(L("roomKinds"), (f) => f.units.includes(id === "dorm" ? "bed" : "room")))}
      {listSection("boards", t("board"), BOARD_TYPES, (id) => t(`boards.${id}`), (id) => by(L("boards"), (f) => f.board === id))}
      {amenitySection}
      {radioSection("distance", t("distance"), t("anyDistance"), DISTANCES_KM, filters.maxDistance, (n) => t("distanceWithin", { km: fmt(n) }), (n) => by(L("distance"), (f) => !n || (f.distanceKm !== undefined && f.distanceKm <= n)), false)}
    </>
  );

  const experienceSections = vk === "experience" && (
    <>
      {listSection("expTypes", t("experienceType"), EXPERIENCE_TYPES, (id) => experienceTypeLabel(id, locale), (id) => by(L("expTypes"), (f) => f.expType === id), {
        allOption: { label: t("allExperiences"), count: L("expTypes").length },
      })}
      {listSection("expLengths", t("experienceLength"), EXPERIENCE_LENGTHS.map((b) => b.id), (id) => t(`expLength.${id}`), (id) => {
        const b = EXPERIENCE_LENGTHS.find((x) => x.id === id)!;
        return by(L("expLengths"), (f) => f.hours >= b.min && f.hours <= b.max);
      })}
      {listSection("timesOfDay", t("timeOfDay"), TIMES_OF_DAY, (id) => t(`timesOfDay.${id}`), (id) => by(L("timesOfDay"), (f) => f.timesOfDay.includes(id)))}
      {(pool.some((f) => f.languages.length > 0) || filters.languages.length > 0) &&
        listSection(
          "languages",
          t("languages"),
          Array.from(new Set([...pool.flatMap((f) => f.languages), ...filters.languages])),
          languageName,
          (id) => by(L("languages"), (f) => f.languages.includes(id))
        )}
      <Section title={t("groupAndAccess")} active={(filters.minGroup ? 1 : 0) + (filters.privateOnly ? 1 : 0) + (filters.accessible ? 1 : 0)} onReset={clear("group", "privateOnly", "accessible")}>
        <ul className="space-y-0.5">
          <li>
            <FilterCheck checked={filters.privateOnly} onChange={() => flip("privateOnly", filters.privateOnly)} label={<OptionLabel label={t("privateOnly")} count={by(L("privateOnly"), (f) => f.privateOnly)} />} />
          </li>
          <li>
            <FilterCheck checked={filters.accessible} onChange={() => flip("accessible", filters.accessible)} label={<OptionLabel label={t("accessible")} count={by(L("accessible"), (f) => f.accessible)} />} />
          </li>
        </ul>
        {pills("group", t("groupSize"), [2, 4, 8, 12], filters.minGroup, (f, n) => (f as ListingFacet).maxGroup >= n, (n) => t("atLeast", { count: n }))}
      </Section>
    </>
  );

  const vehicleSections = vk === "vehicle" && (
    <>
      {listSection("vehicleClasses", t("vehicleClass"), VEHICLE_CLASSES, (id) => t(`vehicleClasses.${id}`), (id) => by(L("vehicleClasses"), (f) => f.vehicleClass === id))}
      {listSection("transmissions", t("transmission"), ["automatic", "manual"], (id) => t(`transmissionTypes.${id}`), (id) => by(L("transmissions"), (f) => f.transmission === id))}
      {listSection("fuels", t("fuel"), ["petrol", "diesel", "hybrid", "electric"], (id) => t(`fuelTypes.${id}`), (id) => by(L("fuels"), (f) => f.fuel === id))}
      <Section title={t("seats")} active={filters.minSeats ? 1 : 0} onReset={clear("seats")}>
        <MinPills
          label={t("seats")}
          values={[undefined, 4, 5, 7, 9]}
          value={filters.minSeats}
          counts={[undefined, 4, 5, 7, 9].map((n) => by(L("seats"), (f) => !n || f.seats >= n))}
          format={(n) => t("atLeast", { count: n })}
          onChange={setMin("seats")}
        />
      </Section>
      {listSection("drivers", t("driver"), DRIVER_OPTIONS, (id) => t(`drivers.${id}`), (id) => by(L("drivers"), (f) => f.driver === id || f.driver === "both"))}
      {amenitySection}
      {toggles(t("rentalOptions"), [
        { group: "unlimitedKm", on: filters.unlimitedKm, label: t("unlimitedKm"), count: by(L("unlimitedKm"), (f) => f.unlimitedKm) },
        { group: "delivery", on: filters.delivery, label: t("delivery"), count: by(L("delivery"), (f) => f.delivery) },
      ])}
      {radioSection("driverAge", t("driverAge"), t("anyAge"), DRIVER_AGES, filters.driverAge, (n) => t("driverAgeValue", { count: n }), (n) => by(L("driverAge"), (f) => !n || (f.driverMinAge !== undefined && f.driverMinAge <= n)), false)}
      {radioSection("deposit", t("deposit"), t("anyDeposit"), DEPOSITS, filters.maxDeposit, depositLabel, (n) => by(L("deposit"), (f) => n === undefined || (f.deposit ?? 0) <= n), false)}
    </>
  );

  const tripSections = vk === "trip" && (
    <>
      {listSection("tripTypes", t("tripType"), TRIP_TYPES, (id) => tripTypeLabel(id, locale), (id) => by(T("tripTypes"), (f) => f.tripType === id), {
        allOption: { label: t("allTrips"), count: T("tripTypes").length },
      })}
      {listSection("durations", t("tripLength"), DURATION_BUCKETS.map((b) => b.id), (id) => t(`duration.${id}`), (id) => {
        const b = DURATION_BUCKETS.find((x) => x.id === id)!;
        return by(T("durations"), (f) => f.days >= b.min && f.days <= b.max);
      })}
      {(tripPool.some((f) => f.months.length > 0) || filters.months.length > 0) &&
        listSection(
          "months",
          t("departureMonth"),
          Array.from(new Set([...tripPool.flatMap((f) => f.months), ...filters.months])).sort((a, b) => a - b).map(String),
          (id) => <span className="capitalize">{monthName(Number(id))}</span>,
          (id) => by(T("months"), (f) => f.months.includes(Number(id)))
        )}
      {listSection("included", t("included"), TRIP_INCLUDED, (id) => t(`includedItems.${id}`), (id) => by(T("included"), (f) => f.included.includes(id)))}
      <Section title={t("groupSize")} active={filters.minGroup ? 1 : 0} onReset={clear("group")}>
        <MinPills
          label={t("groupSize")}
          values={[undefined, 6, 8, 10, 12]}
          value={filters.minGroup}
          counts={[undefined, 6, 8, 10, 12].map((n) => by(T("group"), (f) => !n || f.group >= n))}
          format={(n) => t("atLeast", { count: n })}
          onChange={setMin("group")}
        />
      </Section>
      {listSection("difficulties", t("difficulty"), DIFFICULTIES, (id) => t(`difficulties.${id}`), (id) => by(T("difficulties"), (f) => f.difficulty === id))}
      {toggles(t("agencyOptions"), [{ group: "licensedAgency", on: filters.licensedAgency, label: t("licensedAgency"), count: by(T("licensedAgency"), (f) => f.licensed) }])}
      {(tripPool.some((f) => f.agencyId) || filters.agencies.length > 0) &&
        listSection(
          "agencies",
          t("agency"),
          Array.from(new Set([...tripPool.map((f) => f.agencyId).filter((a): a is string => Boolean(a)), ...filters.agencies])),
          agencyName,
          (id) => by(T("agencies"), (f) => f.agencyId === id),
          { defaultOpen: false }
        )}
    </>
  );

  return (
    <aside aria-label={t("label")} className={cn(embedded ? "" : "rounded-2xl bg-white px-5 pb-3 shadow-e1 ring-1 ring-neutral-200", className)}>
      {/* Header + active filters (sticky inside the scrolling sidebar) */}
      {!embedded ? (
        <div className="sticky top-0 z-[1] -mx-5 rounded-t-2xl bg-white/95 px-5 pb-4 pt-5 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 font-serif text-title text-primary-900">
              {t("title")}
              {activeCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-600 px-1.5 font-sans text-[11px] font-bold tabular-nums text-white">
                  {activeCount}
                </span>
              )}
            </h2>
            <button
              type="button"
              onClick={clearAll}
              disabled={activeCount === 0}
              className="text-sm font-semibold text-accent-700 underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-neutral-500 disabled:no-underline cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
            >
              {t("clearAll")}
            </button>
          </div>
          <ChipList chips={chips} onRemove={(patch) => set(patch)} />
        </div>
      ) : (
        chips.length > 0 && (
          <div className="pb-4 pt-3">
            <ChipList chips={chips} onRemove={(patch) => set(patch)} />
          </div>
        )
      )}

      {/* Category (the modal leaves it to the category chips of the results bar) */}
      {!embedded && (
      <Section title={t("category")}>
        <div role="radiogroup" aria-label={t("category")} className="space-y-0.5">
          {CATEGORIES.map(({ id, Icon }) => (
            <Radio
              key={id}
              name={`${nameBase}-category`}
              checked={currentCategory === id}
              onChange={() => changeCategory(id)}
              label={
                <OptionLabel
                  label={
                    <span className="inline-flex items-center gap-2">
                      <Icon size={15} className="text-secondary-600" aria-hidden="true" />
                      {tSearch(`tabs.${id}`)}
                    </span>
                  }
                  count={categoryCounts?.[id] ?? 0}
                />
              }
            />
          ))}
        </div>
      </Section>
      )}

      {homeSections}
      {hotelSections}
      {experienceSections}
      {vehicleSections}
      {tripSections}

      {/* Price */}
      {prices.length > 1 && (
        <Section title={priceTitle} active={filters.minPrice || filters.maxPrice ? 1 : 0} onReset={clearPrice}>
          <div className="space-y-4">
            <PriceRange
              floor={floor}
              ceil={ceil}
              low={low}
              high={high}
              histogram={histogram}
              minLabel={tFilters("minimum")}
              maxLabel={tFilters("maximum")}
              onChange={(lo, hi) => setDraft({ min: lo <= floor ? "" : String(lo), max: hi >= ceil ? "" : String(hi) })}
            />
            {/* Compact boxes: the currency is in the section title. */}
            <div className="grid grid-cols-2 gap-2">
              {(["min", "max"] as const).map((k) => (
                <label key={k} className="min-w-0 rounded-xl bg-darnaBg px-3 py-2 ring-1 ring-primary/[0.08] focus-within:ring-2 focus-within:ring-accent-600">
                  <span className="block text-[11px] font-semibold uppercase tracking-wide text-neutral-600">
                    {k === "min" ? tFilters("minimum") : tFilters("maximum")}
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={STEP}
                    value={draft[k]}
                    onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
                    placeholder={formatNumber(k === "min" ? floor : ceil, locale)}
                    className="w-full min-w-0 bg-transparent text-sm font-semibold tabular-nums text-primary-900 placeholder:font-medium placeholder:text-neutral-500 focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </label>
              ))}
            </div>
          </div>
        </Section>
      )}

      {/* Booking options (listings) */}
      {!isTrips && bookingOptions}

      {/* Wilaya (departure wilaya for trips) */}
      <Section title={isTrips ? t("departureWilaya") : t("wilaya")} active={filters.wilayas.length} onReset={clear("wilayas")} defaultOpen={filters.wilayas.length > 0}>
        <label className="mb-3 flex h-10 items-center gap-2 rounded-xl bg-darnaBg px-3 ring-1 ring-primary/[0.08] focus-within:ring-2 focus-within:ring-accent-600">
          <BrandSearchIcon size={15} className="shrink-0 text-neutral-600" aria-hidden="true" />
          <span className="sr-only">{t("searchWilaya")}</span>
          <input
            type="search"
            value={wilayaQuery}
            onChange={(e) => setWilayaQuery(e.target.value)}
            placeholder={t("searchWilaya")}
            className="min-w-0 flex-1 bg-transparent text-sm text-primary-900 placeholder:text-neutral-500 focus:outline-none"
          />
        </label>
        {wilayaShown.length === 0 ? (
          <p className="text-meta text-neutral-600">{t("noWilaya")}</p>
        ) : (
          <ul className={cn("space-y-0.5", (q || allWilayas) && "max-h-72 overflow-y-auto overscroll-contain pe-1")}>
            {wilayaShown.map(({ w, count, label }) => (
              <li key={w.code}>
                <FilterCheck
                  checked={filters.wilayas.includes(w.code)}
                  onChange={() => toggle("wilayas", filters.wilayas, w.code)}
                  label={
                    <OptionLabel
                      label={
                        <span className="inline-flex items-center gap-2">
                          <span className="inline-flex h-5 min-w-[1.6rem] items-center justify-center rounded-md bg-tertiary-100 px-1 text-[11px] font-bold tabular-nums text-primary-700">
                            {code(w.code)}
                          </span>
                          {label}
                        </span>
                      }
                      count={count}
                    />
                  }
                />
              </li>
            ))}
          </ul>
        )}
        {!q && (
          <MoreToggle
            expanded={allWilayas}
            onToggle={() => setAllWilayas((v) => !v)}
            moreLabel={t("seeAllWilayas", { count: WILAYAS.length })}
          />
        )}
      </Section>

      {/* Rating */}
      <Section title={t("rating")} active={filters.minRating ? 1 : 0} onReset={clear("rating")}>
        <div role="radiogroup" aria-label={t("rating")} className="space-y-0.5">
          <Radio
            name={`${nameBase}-rating`}
            checked={!filters.minRating}
            onChange={() => set({ minRating: undefined })}
            label={<OptionLabel label={t("anyRating")} count={ratingBase.length} />}
          />
          {RATINGS.map((r) => (
            <Radio
              key={r}
              name={`${nameBase}-rating`}
              checked={filters.minRating === r}
              onChange={() => set({ minRating: String(r) })}
              label={<OptionLabel label={t("ratingAtLeast", { rating: fmt(r, 1) })} count={ratingBase.filter((f) => f.rating >= r).length} />}
            />
          ))}
        </div>
      </Section>
    </aside>
  );
}

/** Label keys that exist in the `amenities` namespace. */
const AMENITY_KEYS = new Set(Object.values(AMENITIES_BY_VERTICAL).flat());

/** SideFilters list field of each list group (for the generic list sections). */
const GROUP_LIST: Record<string, keyof SideFilters> = {
  types: "types",
  hotelKinds: "hotelKinds",
  roomKinds: "roomKinds",
  boards: "boards",
  expTypes: "expTypes",
  expLengths: "expLengths",
  timesOfDay: "timesOfDay",
  languages: "languages",
  vehicleClasses: "vehicleClasses",
  transmissions: "transmissions",
  fuels: "fuels",
  drivers: "drivers",
  tripTypes: "tripTypes",
  durations: "durations",
  months: "months",
  difficulties: "difficulties",
  included: "included",
  agencies: "agencies",
};
/** List groups whose values are numbers in the URL. */
const GROUP_NUMERIC = new Set<ParamGroup>(["months"]);

/** Active filters as removable chips. */
function ChipList({ chips, onRemove }: { chips: { key: string; label: string; patch: Record<string, string | undefined> }[]; onRemove: (patch: Record<string, string | undefined>) => void }) {
  const t = useTranslations("filters.sidebar");
  if (chips.length === 0) return null;
  return (
    <ul aria-label={t("activeFilters")} className="mt-3 flex flex-wrap gap-1.5">
      {chips.map((c) => (
        <li key={c.key} className="max-w-full">
          <button
            type="button"
            onClick={() => onRemove(c.patch)}
            aria-label={t("remove", { label: c.label })}
            className="inline-flex h-7 max-w-full items-center gap-1 rounded-full bg-primary-800 ps-2.5 pe-1.5 text-[12px] font-semibold text-white cursor-pointer transition-colors duration-fast hover:bg-primary-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-1"
          >
            <span className="truncate">{c.label}</span>
            <BrandCloseIcon size={12} aria-hidden="true" className="shrink-0 opacity-80" />
          </button>
        </li>
      ))}
    </ul>
  );
}
