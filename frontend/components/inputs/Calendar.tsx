"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Calendar as DayCalendar, DateRange, Range, RangeKeyDict } from "react-date-range";
import { differenceInCalendarMonths, format, isSameDay, startOfDay, startOfMonth } from "date-fns";
import { dateFnsLocale } from "@/lib/i18n/date-locale";

import "react-date-range/dist/styles.css";
import "react-date-range/dist/theme/default.css";

interface CalendarProps {
  /** Range mode: the selected range (required in range mode, the default). */
  value?: Range;
  onChange?: (value: RangeKeyDict) => void;
  disabledDates?: Date[];
  minDate?: Date;
  maxDate?: Date;
  /**
   * Months shown side by side. A number, or "responsive": two months from the
   * md breakpoint (768px) up, one month on phones. Default 1 (unchanged look).
   */
  months?: number | "responsive";
  /**
   * "range" (default): check-in / check-out. "days": pick separate days
   * (for example 3 and 6 December), each click toggles one day.
   */
  mode?: "range" | "days";
  /** Days mode: the picked days. */
  selectedDays?: Date[];
  /** Days mode: called with the new list (sorted) after each toggle. */
  onDaysChange?: (days: Date[]) => void;
}

/** True from the md breakpoint up (two months fit side by side). */
function useWideScreen(enabled: boolean): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!enabled || typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(min-width: 768px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [enabled]);
  return wide;
}

export default function Calendar({
  value,
  onChange,
  disabledDates,
  minDate,
  maxDate,
  months = 1,
  mode = "range",
  selectedDays,
  onDaysChange,
}: CalendarProps) {
  const locale = useLocale();
  const t = useTranslations("common");
  const wide = useWideScreen(months === "responsive");
  const monthCount = months === "responsive" ? (wide ? 2 : 1) : Math.max(1, months);
  const multi = monthCount > 1;

  // Month change animation: direction of the last move, and a parity bit so the
  // same direction twice in a row still restarts the CSS animation.
  const [slide, setSlide] = useState<{ dir: "next" | "prev"; n: number } | null>(null);
  const shownRef = useRef<Date>(startOfMonth((mode === "days" ? selectedDays?.[0] : value?.startDate) ?? new Date()));
  const onShownDateChange = useCallback((date: Date) => {
    const previous = shownRef.current;
    shownRef.current = startOfMonth(date);
    const diff = differenceInCalendarMonths(date, previous);
    if (diff !== 0) setSlide((s) => ({ dir: diff > 0 ? "next" : "prev", n: s ? s.n + 1 : 0 }));
  }, []);

  const shared = {
    locale: dateFnsLocale(locale),
    ariaLabels: {
      prevButton: t("previousMonth"),
      nextButton: t("nextMonth"),
      monthPicker: t("monthPicker"),
      yearPicker: t("yearPicker"),
    },
    months: monthCount,
    direction: multi ? ("horizontal" as const) : ("vertical" as const),
    showMonthArrow: true,
    minDate: minDate || new Date(),
    maxDate,
    disabledDates,
    onShownDateChange,
    // Picking a day in the second month must not scroll the view back.
    preventSnapRefocus: true,
    calendarFocus: "forwards" as const,
  };

  // Days mode: the calendar's own "date" is only the anchor that keeps the
  // view where the user is (the last day clicked); it is visually hidden and
  // the picked days are drawn by dayContentRenderer.
  const picked = useMemo(() => (selectedDays ?? []).map((d) => startOfDay(d)), [selectedDays]);
  const [anchor, setAnchor] = useState<Date>(() => picked[0] ?? new Date());
  const toggleDay = useCallback(
    (day: Date) => {
      const d = startOfDay(day);
      setAnchor(d);
      const exists = picked.some((p) => isSameDay(p, d));
      const next = exists ? picked.filter((p) => !isSameDay(p, d)) : [...picked, d];
      onDaysChange?.(next.sort((a, b) => a.getTime() - b.getTime()));
    },
    [picked, onDaysChange]
  );
  const renderDay = useCallback(
    (day: Date) => {
      const isPicked = picked.some((p) => isSameDay(p, day));
      return <span className={isPicked ? "darna-day-picked" : undefined}>{format(day, "d")}</span>;
    },
    [picked]
  );

  return (
    // Styled by the "BLADUS kit, date range picker" block in styles/globals.css (range tint,
    // today dot, muted past days, chevron arrows mirrored in RTL, month slide).
    <div
      className={[
        "darna-calendar-wrapper w-full flex justify-center",
        multi ? "darna-calendar-wrapper--multi" : "",
        mode === "days" ? "darna-calendar-wrapper--days" : "",
      ].join(" ")}
      data-slide={slide ? `${slide.dir}-${slide.n % 2}` : undefined}
    >
      {mode === "days" ? (
        <DayCalendar
          {...shared}
          date={anchor}
          onChange={toggleDay}
          dragSelectionEnabled={false}
          showPreview={false}
          color="transparent"
          dayContentRenderer={renderDay}
        />
      ) : (
        <DateRange
          {...shared}
          rangeColors={["#0B57D0"]}
          ranges={[value ?? { startDate: undefined, endDate: undefined, key: "selection" }]}
          date={new Date()}
          onChange={(ranges) => onChange?.(ranges)}
          showDateDisplay={false}
        />
      )}
    </div>
  );
}
