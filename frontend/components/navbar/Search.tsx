"use client";

import { isVerticalEnabled } from "@/lib/verticals";
import React, { useState, useRef, useCallback, useEffect } from "react";
import { useRouter } from "@/navigation";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, m } from "framer-motion";
import { BrandSearchIcon, BrandPinIcon } from "@/components/icons";
import type { Range } from "react-date-range";
import { useLocale, useTranslations } from "next-intl";
import { useVertical } from "@/hook/useVertical";
import type { ListingVertical } from "@/types";
import { useDismiss } from "@/hook/useDismiss";
import { useDestinationLabel } from "@/hook/useDestinationLabel";
import { shortDayLabel } from "@/components/search/dateLabels";
import { Popover, cn } from "@/components/ui";
import { dur, ease, spring } from "@/lib/motion";

import WherePopover from "./search/WherePopover";
import { formatDays, parseDays, placeFromParams, placeToQuery, type SearchPlace } from "@/components/search/searchPlace";
import type { FlexDays } from "./search/WhenPopover";
import dynamic from "next/dynamic";
import WhoPopover, { DEFAULT_PARTY, partyGuests, type Party } from "./search/WhoPopover";
import TypePopover from "./search/TypePopover";
import { experienceTypeLabel, isExperienceType, isTripType, tripTypeLabel } from "@/lib/catalog-types";

/**
 * The dates popover carries react-date-range, date-fns locales and their CSS (~120 KB JS).
 * It only renders once "When" is opened, so it is loaded on demand: fetching starts as soon
 * as the pointer or keyboard focus reaches the bar, which keeps the first open instant
 * without putting the calendar on the home page's critical path.
 */
const loadWhenPopover = () => import("./search/WhenPopover");
const WhenPopover = dynamic(loadWhenPopover, {
  ssr: false,
  loading: () => <div aria-hidden="true" className="skeleton h-[22rem] w-[min(40rem,calc(100vw-2rem))] rounded-2xl" />,
});

type PopoverType = "what" | "where" | "when" | "who" | null;

interface SearchProps {
  isHero?: boolean;
  scrollProgress?: number;
  /** Always-open full-width bar for the home hero card (no scroll morph, no pill). */
  inline?: boolean;
  /** Told when the compact pill opens into the full bar (the header makes room for it). */
  onExpandedChange?: (expanded: boolean) => void;
}

const segmentBase =
  "relative flex h-full w-full min-w-0 flex-col justify-center rounded-full px-5 text-start cursor-pointer select-none " +
  "transition-[background-color,box-shadow] duration-fast ease-standard " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-600";

/**
 * Header search: a segmented glass bar (Where · When · Who) with kit Popovers that scale
 * from the corner nearest their segment. On the home hero it morphs with scroll; elsewhere
 * it rests as a compact pill that expands into the full bar when clicked.
 */
/** Verticals the search URL may carry in ?vertical= (the header bar follows it). */
const URL_VERTICALS: string[] = ["home", "hotel", "experience", "trip", "vehicle"];

export default function Search({ isHero = false, scrollProgress = 0, inline = false, onExpandedChange }: SearchProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const locale = useLocale();
  const tNav = useTranslations("nav");
  const tCommon = useTranslations("common");
  const t = useTranslations("search");
  const destinationLabel = useDestinationLabel();
  const activeVertical = useVertical((s) => s.activeVertical);
  const setActiveVertical = useVertical((s) => s.setActiveVertical);

  const [activePopover, setActivePopover] = useState<PopoverType>(null);
  const [expanded, setExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLButtonElement>(null);

  // Where: the chosen place (commune, wilaya, current location or text) and the text in the field.
  const [place, setPlace] = useState<SearchPlace | null>(() => placeFromParams((k) => searchParams?.get(k)));
  const [query, setQuery] = useState<string>(() => (place && place.kind !== "near" ? place.label : ""));
  const onQueryChange = useCallback((value: string) => {
    setQuery(value);
    setPlace(value.trim() ? { kind: "text", label: value } : null);
  }, []);
  // Experiences: separate days (dates=2026-12-03,2026-12-06) instead of a range.
  const [days, setDays] = useState<Date[]>(() => parseDays(searchParams?.get("dates")));
  const [dateRange, setDateRange] = useState<Range>({
    startDate: searchParams?.get("startDate") ? new Date(searchParams.get("startDate")!) : undefined,
    endDate: searchParams?.get("endDate") ? new Date(searchParams.get("endDate")!) : undefined,
    key: "selection",
  });
  const [flexDays, setFlexDays] = useState<FlexDays>(0);
  const [party, setParty] = useState<Party>(() => {
    const num = (k: string, d: number) => {
      const v = parseInt(searchParams?.get(k) || "", 10);
      return Number.isFinite(v) && v >= 0 ? v : d;
    };
    const guests = num("guests", 1);
    const children = num("children", 0);
    return { adults: num("adults", Math.max(1, guests - children)), children, infants: num("infants", 0), pets: num("pets", 0), rooms: num("rooms", 1) };
  });
  // The header bar stays mounted across client navigations: follow the URL when it changes
  // (e.g. after searching from the home hero) so the summary shows the current place and dates.
  const paramsKey = searchParams?.toString() ?? "";
  // null on mount so a page opened directly on /search?vertical=... also sets the header type.
  const lastParamsKey = useRef<string | null>(null);
  useEffect(() => {
    if (lastParamsKey.current === paramsKey) return;
    lastParamsKey.current = paramsKey;
    const get = (k: string) => searchParams?.get(k);
    const next = placeFromParams(get);
    setPlace(next);
    setQuery(next && next.kind !== "near" ? next.label : "");
    setDays(parseDays(get("dates")));
    const urlVertical = get("vertical");
    if (urlVertical && URL_VERTICALS.includes(urlVertical) && isVerticalEnabled(urlVertical)) setActiveVertical(urlVertical as ListingVertical);
    setDateRange({
      startDate: get("startDate") ? new Date(get("startDate")!) : undefined,
      endDate: get("endDate") ? new Date(get("endDate")!) : undefined,
      key: "selection",
    });
  }, [paramsKey, searchParams, setActiveVertical]);
  const guestCount = partyGuests(party);
  const [types, setTypes] = useState<string[]>(() =>
    (searchParams?.get("expType") || searchParams?.get("tripType") || "").split(",").filter(Boolean)
  );

  // On non-hero pages progress is always 1 (docked).
  const progress = isHero ? scrollProgress : 1;
  const docked = progress >= 0.5;
  const showBar = inline || !docked || expanded;

  const collapse = useCallback(() => {
    setActivePopover(null);
    setExpanded(false);
  }, []);
  useDismiss(expanded || activePopover !== null, containerRef, collapse, summaryRef);
  useEffect(() => {
    onExpandedChange?.(expanded);
  }, [expanded, onExpandedChange]);

  const vertical = activeVertical || "home";
  const typeVertical = vertical === "experience" || vertical === "trip" ? vertical : null;
  // Keep only types that belong to the active vertical.
  const activeTypes = types.filter((id) => (typeVertical === "experience" ? isExperienceType(id) : typeVertical === "trip" ? isTripType(id) : false));
  const labels = {
    whereTitle: t(`bar.${vertical}.whereTitle`),
    wherePlaceholder: t(`bar.${vertical}.wherePlaceholder`),
    whenTitle: t(`bar.${vertical}.whenTitle`),
    whenPlaceholder: t(`bar.${vertical}.whenPlaceholder`),
    whoTitle: t(`bar.${vertical}.whoTitle`),
    whoPlaceholder: t(`bar.${vertical}.whoPlaceholder`),
    whoSubtitle: t(`bar.${vertical}.whoSubtitle`),
  };

  const verticalTabLabel: Record<string, string> = {
    home: tNav("tabHomes"),
    hotel: tNav("tabHotels"),
    experience: tNav("tabExperiences"),
    vehicle: tNav("tabVehicles"),
    trip: tNav("tabTrips"),
  };

  const pickDays = vertical === "experience";
  const formattedDates = pickDays
    ? days.length === 0
      ? ""
      : days.length <= 2
        ? days.map((d) => shortDayLabel(d, locale)).join(", ")
        : `${shortDayLabel(days[0], locale)} · ${t("days.count", { count: days.length })}`
    : dateRange.startDate && dateRange.endDate
      ? tCommon("dateRange", { start: shortDayLabel(dateRange.startDate, locale), end: shortDayLabel(dateRange.endDate, locale) }) +
        (flexDays ? ` · ${t("flex.short", { count: flexDays })}` : "")
      : "";

  const typeSummary =
    activeTypes.length === 0
      ? ""
      : activeTypes.length === 1
        ? typeVertical === "experience"
          ? experienceTypeLabel(activeTypes[0], locale)
          : tripTypeLabel(activeTypes[0], locale)
        : t("typeCount", { count: activeTypes.length });

  const partyIsDefault = party.adults === 1 && party.children === 0 && party.infants === 0 && party.pets === 0 && party.rooms === 1;
  const guestSummary = partyIsDefault
    ? ""
    : vertical === "vehicle"
      ? t("passengerCount", { count: guestCount })
      : [
          vertical === "hotel" ? t("roomCount", { count: party.rooms }) : null,
          t("guestCount", { count: guestCount }),
          party.infants > 0 && vertical === "home" ? t("infantCount", { count: party.infants }) : null,
          party.pets > 0 && vertical === "home" ? t("petCount", { count: party.pets }) : null,
        ]
          .filter(Boolean)
          .join(" · ");

  const destinationText = !place
    ? ""
    : place.kind === "near"
      ? t("where.nearMe")
      : place.kind === "text"
        ? destinationLabel(place.label)
        : place.label;

  const handleSearch = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation();
      collapse();
      const query = new URLSearchParams(placeToQuery(place));
      if (activeVertical) query.set("vertical", activeVertical);
      if (pickDays) {
        if (days.length) query.set("dates", formatDays(days));
      } else {
        if (dateRange.startDate) query.set("startDate", dateRange.startDate.toISOString());
        if (dateRange.endDate) query.set("endDate", dateRange.endDate.toISOString());
      }
      if (guestCount > 1) query.set("guests", guestCount.toString());
      if (!partyIsDefault && vertical !== "vehicle") {
        query.set("adults", String(party.adults));
        if (party.children) query.set("children", String(party.children));
        if (party.infants && vertical === "home") query.set("infants", String(party.infants));
        if (party.pets && vertical === "home") query.set("pets", String(party.pets));
        if (vertical === "hotel") query.set("rooms", String(party.rooms));
      }
      if (typeVertical && activeTypes.length) query.set(typeVertical === "experience" ? "expType" : "tripType", activeTypes.join(","));
      router.push(`/search?${query.toString()}`);
    },
    [place, activeVertical, pickDays, days, dateRange, guestCount, party, partyIsDefault, vertical, typeVertical, activeTypes, router, collapse]
  );

  const handleSelectDestination = (next: SearchPlace) => {
    setPlace(next);
    setQuery(next.kind === "near" ? "" : next.label);
    setActivePopover("when");
  };

  const openFor = (type: Exclude<PopoverType, null>) => (open: boolean) => {
    if (open) setActivePopover(type);
    else setActivePopover((cur) => (cur === type ? null : cur));
  };

  // Hero scroll morph (GPU transform only).
  const translateY = isHero ? (1 - progress) * 88 : 0;
  const scale = isHero ? 1 - progress * 0.14 : 1;
  const anyOpen = activePopover !== null;

  const segment = (type: Exclude<PopoverType, null>, title: string, value: string, placeholder: string, withIcon = false) => (
    <button
      type="button"
      className={cn(
        segmentBase,
        withIcon && "ps-4",
        inline && "rounded-xl",
        activePopover === type ? "bg-white shadow-e2" : anyOpen ? "hover:bg-white/70" : "hover:bg-primary/[0.04]"
      )}
    >
      <span className="flex items-center gap-2.5 min-w-0">
        {withIcon && <BrandPinIcon size={20} strokeWidth={1.75} className="shrink-0 text-accent-600" aria-hidden="true" />}
        <span className="flex min-w-0 flex-col">
          <span className={cn("font-semibold text-primary-900", inline ? "text-sm" : "text-eyebrow uppercase")}>{title}</span>
          <span className={cn("mt-0.5 truncate text-sm", value ? "font-medium text-primary-900" : "text-neutral-600")}>{value || placeholder}</span>
        </span>
      </span>
    </button>
  );

  const divider = (hidden: boolean) => (
    <span aria-hidden="true" className={cn("h-7 w-px shrink-0 bg-primary/[0.1] transition-opacity duration-fast", hidden && "opacity-0")} />
  );

  return (
    <div
      ref={containerRef}
      onPointerEnter={loadWhenPopover}
      onFocusCapture={loadWhenPopover}
      className={cn("relative", anyOpen || expanded ? "z-[100]" : "z-30")}
      style={
        inline
          ? undefined
          : {
              transform: `translate3d(0, ${translateY}px, 0) scale(${scale})`,
              transformOrigin: "center center",
              transition: "transform 75ms cubic-bezier(0.16, 1, 0.3, 1)",
            }
      }
    >
      <AnimatePresence initial={false} mode="popLayout">
        {showBar ? (
          <m.div
            key="bar"
            role="search"
            aria-label={tNav("search")}
            initial={inline ? false : { opacity: 0, scaleX: 0.62, scaleY: 0.8 }}
            animate={{ opacity: Math.max(0, isHero && !expanded ? 1 - progress * 2.2 : 1), scaleX: 1, scaleY: 1, transition: spring.layout }}
            exit={{ opacity: 0, scaleX: 0.7, scaleY: 0.85, transition: { duration: dur.fast, ease: ease.standard } }}
            className={cn(
              "mx-auto flex items-center p-1.5 transition-[background-color,box-shadow] duration-base ease-standard",
              inline
                ? "h-[clamp(56px,8vh,76px)] w-full rounded-2xl ring-1 ring-tertiary-300"
                : "h-[66px] rounded-full",
              anyOpen ? "bg-darnaBg-300 shadow-e3" : inline ? "bg-white shadow-e1" : "bg-white shadow-e3 hover:shadow-e4"
            )}
            style={inline ? undefined : { width: isHero && !expanded ? "calc(100vw - 32px)" : "min(640px, calc(100vw - 32px))", maxWidth: 768 }}
          >
            {typeVertical && (
              <>
                <Popover
                  ariaLabel={t(`bar.${typeVertical}.typeTitle`)}
                  align="start"
                  open={activePopover === "what"}
                  onOpenChange={openFor("what")}
                  wrapperClassName="h-full flex-1 min-w-0"
                  className="p-5 rounded-3xl shadow-e4 mt-1"
                  trigger={segment("what", t(`bar.${typeVertical}.typeTitle`), typeSummary, t(`bar.${typeVertical}.typePlaceholder`))}
                >
                  <TypePopover vertical={typeVertical} selected={activeTypes} onChange={setTypes} onApply={() => setActivePopover("where")} />
                </Popover>
                {divider(activePopover === "what" || activePopover === "where")}
              </>
            )}

            <Popover
              ariaLabel={labels.whereTitle}
              align={typeVertical ? "center" : "start"}
              open={activePopover === "where"}
              onOpenChange={openFor("where")}
              wrapperClassName="h-full flex-[1.25] min-w-0"
              className="p-3 rounded-3xl shadow-e4 mt-1"
              trigger={segment("where", labels.whereTitle, destinationText, labels.wherePlaceholder, true)}
            >
              <WherePopover query={query} onQueryChange={onQueryChange} onSelect={handleSelectDestination} placeholder={labels.wherePlaceholder} />
            </Popover>

            {divider(activePopover === "where" || activePopover === "when")}

            <Popover
              ariaLabel={labels.whenTitle}
              align="center"
              open={activePopover === "when"}
              onOpenChange={openFor("when")}
              wrapperClassName="h-full flex-1 min-w-0"
              className="p-5 rounded-3xl shadow-e4 mt-1"
              trigger={segment("when", labels.whenTitle, formattedDates, labels.whenPlaceholder)}
            >
              <WhenPopover
                dateRange={dateRange}
                onChangeDateRange={setDateRange}
                onClear={() => (pickDays ? setDays([]) : setDateRange({ startDate: undefined, endDate: undefined, key: "selection" }))}
                onApply={() => setActivePopover("who")}
                label={labels.whenPlaceholder}
                flexDays={flexDays}
                onFlexDaysChange={setFlexDays}
                mode={pickDays ? "days" : "range"}
                days={days}
                onChangeDays={setDays}
              />
            </Popover>

            {divider(activePopover === "when" || activePopover === "who")}

            <Popover
              ariaLabel={labels.whoTitle}
              align="end"
              open={activePopover === "who"}
              onOpenChange={openFor("who")}
              wrapperClassName="h-full flex-1 min-w-0"
              className="p-5 rounded-3xl shadow-e4 mt-1"
              trigger={segment("who", labels.whoTitle, guestSummary, labels.whoPlaceholder)}
            >
              <WhoPopover vertical={vertical as "home"} party={party} onChange={setParty} onApply={() => setActivePopover(null)} />
            </Popover>

            <m.button
              type="button"
              onClick={handleSearch}
              aria-label={tNav("search")}
              whileTap={{ scale: 0.95 }}
              transition={spring.press}
              className={cn(
                "ms-1 flex shrink-0 items-center justify-center gap-2 bg-cta text-sm font-semibold text-white shadow-glow cursor-pointer transition-[filter,padding] duration-fast ease-standard hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2",
                inline ? "h-full rounded-xl px-6 md:px-8" : "h-[52px] rounded-full px-5"
              )}
            >
              <BrandSearchIcon size={18} strokeWidth={2.2} />
              <span className={cn("hidden lg:inline", !anyOpen && !inline && "lg:hidden xl:inline")} aria-hidden="true">
                {tNav("search")}
              </span>
            </m.button>
          </m.div>
        ) : (
          <m.div
            key="pill"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: Math.max(0, isHero ? (progress - 0.4) * 1.66 : 1), scale: 1, transition: { duration: dur.base, ease: ease.out } }}
            exit={{ opacity: 0, scale: 0.94, transition: { duration: dur.micro } }}
            className="mx-auto flex h-12 max-w-[520px] items-center gap-2 rounded-full bg-white ps-1.5 pe-1.5 shadow-e2 transition-shadow duration-fast ease-standard hover:shadow-e3"
          >
            <button
              ref={summaryRef}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={false}
              onClick={() => {
                setExpanded(true);
                setActivePopover(typeVertical ? "what" : "where");
              }}
              className="flex h-full min-w-0 items-center rounded-full ps-3 text-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
            >
              <span className="flex min-w-0 max-w-[150px] items-center gap-1.5 font-semibold text-primary-900">
                <BrandPinIcon size={15} strokeWidth={2} className="shrink-0 text-accent-600" aria-hidden="true" />
                <span className="truncate">{destinationText || t("anywhereInAlgeria")}</span>
              </span>
              <span aria-hidden="true" className="mx-3 h-5 w-px shrink-0 bg-primary/[0.12]" />
              <span className="max-w-[120px] truncate font-medium text-primary-800">
                {formattedDates || verticalTabLabel[vertical] || tCommon("anyWeek")}
              </span>
              <span aria-hidden="true" className="mx-3 h-5 w-px shrink-0 bg-primary/[0.12]" />
              <span className="max-w-[160px] truncate text-primary-700">{guestSummary || tNav("addGuests")}</span>
            </button>
            <button
              type="button"
              onClick={handleSearch}
              aria-label={tNav("search")}
              className="ms-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cta text-white shadow-glow cursor-pointer transition-[filter] duration-fast hover:brightness-110 before:absolute before:-inset-1 before:content-[''] relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2"
            >
              <BrandSearchIcon size={15} strokeWidth={2.4} />
            </button>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
