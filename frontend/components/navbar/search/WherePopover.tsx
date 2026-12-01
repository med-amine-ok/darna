"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BrandPinIcon, BrandSearchIcon, BrandCompassIcon } from "@/components/icons";
import { POPULAR_DESTINATIONS, type Destination } from "@/components/search/destinations";
import { NEAR_RADIUS_KM, type PlaceHits, type SearchPlace } from "@/components/search/searchPlace";
import { searchPlacesAction } from "@/app/actions/geo";

export type DestinationItem = Destination;

interface WherePopoverProps {
  query: string;
  onQueryChange?: (value: string) => void;
  /** A place was chosen: popular destination or free text, commune, wilaya, or current location. */
  onSelect: (place: SearchPlace) => void;
  placeholder?: string;
  autoFocus?: boolean;
  /** Taller list for full-screen use (search modal). */
  tall?: boolean;
}

type GeoError = "denied" | "unavailable" | "timeout" | "unsupported";

const DEBOUNCE_MS = 250;
const fold = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const rowClass =
  "group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-start cursor-pointer transition-colors duration-fast ease-standard hover:bg-primary/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-600";
const tileClass =
  "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-tertiary-100 text-primary-700 transition-colors duration-fast group-hover:bg-accent-50 group-hover:text-accent-700";
const headingClass = "px-2 pb-1.5 pt-2 text-eyebrow uppercase font-semibold text-primary-500";

/**
 * Destination picker: "use my current location", then a free-text field that
 * searches every Algerian wilaya and commune (debounced, Enter takes the first
 * hit); with no text, popular destinations numbered like Algerian plates.
 */
export default function WherePopover({ query, onQueryChange, onSelect, placeholder, autoFocus = true, tall = false }: WherePopoverProps) {
  const t = useTranslations("search");
  const locale = useLocale();
  const inputId = useId();
  const statusId = useId();

  const text = query.trim();
  const searching = text.length >= 2;

  // Remote hits (wilayas + communes) for the current text.
  const [hits, setHits] = useState<PlaceHits | null>(null);
  const [hitsFor, setHitsFor] = useState("");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const requestRef = useRef(0);

  useEffect(() => {
    if (!searching) {
      setHits(null);
      setHitsFor("");
      setLoading(false);
      setFailed(false);
      return;
    }
    const id = ++requestRef.current;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await searchPlacesAction(text, locale);
        if (id !== requestRef.current) return;
        if (result.ok) {
          setHits(result.data);
          setFailed(false);
        } else {
          setHits(null);
          setFailed(true);
        }
        setHitsFor(text);
      } catch {
        if (id === requestRef.current) {
          setHits(null);
          setFailed(true);
        }
      } finally {
        if (id === requestRef.current) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [text, searching, locale]);

  // Popular destinations: all of them without text, the matching ones as a fallback while typing.
  const popular = useMemo(() => {
    if (!text) return POPULAR_DESTINATIONS;
    const needle = fold(text);
    return POPULAR_DESTINATIONS.filter((d) => [d.name, t(`destinations.${d.key}.name`)].some((s) => fold(s).includes(needle)));
  }, [text, t]);

  // While the next answer loads, the previous hits stay on screen (no flicker between keystrokes).
  const fresh = hits && (hitsFor === text || loading) ? hits : null;
  const wilayas = fresh?.wilayas ?? [];
  const communes = fresh?.communes ?? [];
  const showPopular = !searching || failed || (!fresh && !loading) || (fresh !== null && wilayas.length + communes.length === 0 && popular.length > 0);

  const firstPlace = (): SearchPlace | null => {
    if (wilayas[0]) return { kind: "wilaya", code: wilayas[0].code, label: wilayas[0].name };
    if (communes[0]) return { kind: "commune", id: communes[0].id, label: communes[0].name, wilayaCode: communes[0].wilayaCode };
    if (popular[0] && text) return { kind: "text", label: popular[0].name };
    return text ? { kind: "text", label: text } : null;
  };

  // Current location.
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<GeoError | null>(null);
  const useMyLocation = () => {
    setGeoError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoError("unsupported");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onSelect({ kind: "near", lat: pos.coords.latitude, lng: pos.coords.longitude, radiusKm: NEAR_RADIUS_KM });
      },
      (err) => {
        setLocating(false);
        setGeoError(err.code === err.PERMISSION_DENIED ? "denied" : err.code === err.TIMEOUT ? "timeout" : "unavailable");
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 }
    );
  };
  const geoMessage = {
    denied: t("where.errorDenied"),
    unavailable: t("where.errorUnavailable"),
    timeout: t("where.errorTimeout"),
    unsupported: t("where.errorUnsupported"),
  };

  const resultCount = wilayas.length + communes.length;

  return (
    <div className={tall ? "w-full" : "w-[min(26rem,calc(100vw-2rem))]"}>
      {onQueryChange && (
        <div className="relative mb-2">
          <label htmlFor={inputId} className="sr-only">
            {placeholder ?? t("bar.home.wherePlaceholder")}
          </label>
          <BrandSearchIcon size={18} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-primary-500" aria-hidden="true" />
          <input
            id={inputId}
            type="search"
            autoComplete="off"
            autoFocus={autoFocus}
            value={query}
            aria-describedby={statusId}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              const place = firstPlace();
              if (place) {
                e.preventDefault();
                onSelect(place);
              }
            }}
            placeholder={placeholder ?? t("bar.home.wherePlaceholder")}
            className="h-12 w-full rounded-xl bg-darnaBg-300/60 ps-11 pe-4 text-base text-primary-900 placeholder:text-primary-500 outline-none ring-1 ring-transparent transition-[box-shadow,background-color] duration-fast focus:bg-white focus:ring-primary/15 focus-visible:ring-2 focus-visible:ring-accent-600 sm:text-sm"
          />
        </div>
      )}

      {/* Screen readers: how many places match (updated after each search). */}
      <p id={statusId} role="status" aria-live="polite" className="sr-only">
        {searching ? (loading ? t("where.searching") : fresh ? t("where.resultsCount", { count: resultCount }) : "") : ""}
      </p>

      <div className={tall ? "-mx-1" : "-mx-1 max-h-[360px] overflow-y-auto overscroll-contain"}>
        {/* Current location, always first */}
        <button type="button" onClick={useMyLocation} disabled={locating} aria-busy={locating} className={`${rowClass} disabled:cursor-progress`}>
          <span className={`${tileClass} bg-accent-50 text-accent-700`}>
            <BrandCompassIcon size={20} strokeWidth={1.75} aria-hidden="true" className={locating ? "animate-spin motion-reduce:animate-none" : undefined} />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold text-primary-900">{locating ? t("where.locating") : t("where.currentLocation")}</span>
            <span className="truncate text-meta text-primary-500">{t("where.currentLocationHint")}</span>
          </span>
        </button>
        {geoError && (
          <p role="alert" className="mx-2.5 mb-1 mt-1 rounded-lg bg-red-50 px-3 py-2 text-meta text-red-700">
            {geoMessage[geoError]}
          </p>
        )}

        {searching && loading && !fresh && (
          <p className="px-3 py-3 text-meta text-primary-500" aria-hidden="true">
            {t("where.searching")}
          </p>
        )}

        {wilayas.length > 0 && (
          <>
            <h2 className={headingClass}>{t("where.wilayas")}</h2>
            <ul>
              {wilayas.map((w) => (
                <li key={`w${w.code}`}>
                  <button type="button" onClick={() => onSelect({ kind: "wilaya", code: w.code, label: w.name })} className={rowClass}>
                    <span className={tileClass}>
                      <BrandPinIcon size={20} strokeWidth={1.75} aria-hidden="true" />
                      <span className="absolute -bottom-1 -end-1 rounded-md bg-white px-1 text-[11px] font-semibold tabular-nums text-primary-700 shadow-e1">
                        {String(w.code).padStart(2, "0")}
                      </span>
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-semibold text-primary-900">{w.name}</span>
                      <span className="truncate text-meta text-primary-500">{t("where.wholeWilaya")}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {communes.length > 0 && (
          <>
            <h2 className={headingClass}>{t("where.communes")}</h2>
            <ul>
              {communes.map((c) => (
                <li key={`c${c.id}`}>
                  <button
                    type="button"
                    onClick={() => onSelect({ kind: "commune", id: c.id, label: c.name, wilayaCode: c.wilayaCode })}
                    className={rowClass}
                  >
                    <span className={tileClass}>
                      <BrandPinIcon size={18} strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-semibold text-primary-900">{c.name}</span>
                      <span className="truncate text-meta text-primary-500">
                        {t("where.communeIn", { wilaya: c.wilayaName, code: String(c.wilayaCode).padStart(2, "0") })}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {failed && searching && (
          <p className="px-3 pt-2 text-meta text-primary-500">{t("where.searchFailed")}</p>
        )}

        {showPopular && popular.length > 0 && (
          <>
            <h2 className={headingClass}>{!text ? t("popularDestinations") : t("matchingDestinations")}</h2>
            <ul>
              {popular.map((item) => (
                <li key={item.key}>
                  <button type="button" onClick={() => onSelect({ kind: "text", label: item.name })} className={rowClass}>
                    <span className={tileClass}>
                      <BrandPinIcon size={20} strokeWidth={1.75} aria-hidden="true" />
                      <span className="absolute -bottom-1 -end-1 rounded-md bg-white px-1 text-[11px] font-semibold tabular-nums text-primary-700 shadow-e1">
                        {String(item.wilaya).padStart(2, "0")}
                      </span>
                    </span>
                    <span className="truncate text-sm font-semibold text-primary-900">{t(`destinations.${item.key}.name`)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {searching && fresh && resultCount === 0 && popular.length === 0 && (
          <div className="px-4 py-5 text-center">
            <p className="text-sm text-primary-600">{t("noDestinationsFound", { query: text })}</p>
            <button
              type="button"
              onClick={() => onSelect({ kind: "text", label: text })}
              className="mt-2 rounded text-meta font-semibold text-primary-800 underline underline-offset-4 cursor-pointer hover:text-primary-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
            >
              {t("where.useText", { query: text })}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
