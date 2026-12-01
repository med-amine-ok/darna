"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { Button, Select } from "@/components/ui";
import { BrandPinIcon } from "@/components/icons";
import { listGeoCommunesAction, listGeoWilayasAction, type GeoOption } from "@/app/actions/host";
import { STEP_ERROR_ID } from "./data";

// Leaflet touches `window`, so the map is client-only.
const LocationMap = dynamic(() => import("@/components/Map"), { ssr: false });

/** A place picked from the /geo API: wilaya, commune and an optional exact point. */
export interface GeoPlace {
  wilayaCode: number | null;
  wilayaName: string;
  communeId: number | null;
  communeName: string;
  latlng: [number, number] | null;
}

export const EMPTY_GEO_PLACE: GeoPlace = { wilayaCode: null, wilayaName: "", communeId: null, communeName: "", latlng: null };

/** Squared distance in degrees, enough to find the closest centre point. */
const dist2 = (a: [number, number], lat: number | null, lng: number | null) =>
  lat === null || lng === null ? Number.POSITIVE_INFINITY : (a[0] - lat) ** 2 + (a[1] - lng) ** 2;

/**
 * Wilaya and commune pickers backed by GET /api/v1/geo (wilayas, then the
 * communes of the chosen wilaya), plus an optional "use my current location"
 * button that fills the exact point and selects the closest wilaya and
 * commune. Used for the departure point of circuits, the meeting point of
 * experiences and the solo host address.
 */
export default function GeoPlacePicker({
  idPrefix,
  value,
  onChange,
  invalidWilaya = false,
  invalidCommune = false,
  allowCurrentLocation = false,
  showMap = false,
}: {
  idPrefix: string;
  value: GeoPlace;
  onChange: (next: GeoPlace) => void;
  invalidWilaya?: boolean;
  invalidCommune?: boolean;
  allowCurrentLocation?: boolean;
  showMap?: boolean;
}) {
  const t = useTranslations("hostOnboarding.geo");
  const locale = useLocale();
  const [wilayas, setWilayas] = useState<GeoOption[]>([]);
  const [communes, setCommunes] = useState<GeoOption[]>([]);
  const [loadingCommunes, setLoadingCommunes] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [locating, setLocating] = useState(false);
  const [gpsMessage, setGpsMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  // Latest value for async callbacks (a GPS answer can arrive after other edits).
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    let alive = true;
    listGeoWilayasAction(locale).then((result) => {
      if (!alive) return;
      if (result.ok) setWilayas(result.data);
      else setLoadError(true);
    });
    return () => {
      alive = false;
    };
  }, [locale]);

  const loadCommunes = async (code: number): Promise<GeoOption[]> => {
    setLoadingCommunes(true);
    const result = await listGeoCommunesAction(code, locale);
    setLoadingCommunes(false);
    if (!result.ok) {
      setLoadError(true);
      return [];
    }
    setCommunes(result.data);
    return result.data;
  };

  // Communes of the wilaya already chosen (draft restored, edit screen).
  useEffect(() => {
    if (value.wilayaCode) void loadCommunes(value.wilayaCode);
    else setCommunes([]);
    // Only when the wilaya changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.wilayaCode, locale]);

  const pickWilaya = (raw: string) => {
    const code = Number(raw) || null;
    const wilaya = wilayas.find((w) => w.id === code);
    onChange({
      ...valueRef.current,
      wilayaCode: code,
      wilayaName: wilaya?.name ?? "",
      communeId: null,
      communeName: "",
      latlng: wilaya && wilaya.lat !== null && wilaya.lng !== null ? [wilaya.lat, wilaya.lng] : valueRef.current.latlng,
    });
  };

  const pickCommune = (raw: string) => {
    const id = Number(raw) || null;
    const commune = communes.find((c) => c.id === id);
    onChange({
      ...valueRef.current,
      communeId: id,
      communeName: commune?.name ?? "",
      latlng: commune && commune.lat !== null && commune.lng !== null ? [commune.lat, commune.lng] : valueRef.current.latlng,
    });
  };

  const useCurrentLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsMessage({ tone: "error", text: t("gpsUnsupported") });
      return;
    }
    setLocating(true);
    setGpsMessage(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const point: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        const wilaya = [...wilayas].sort((a, b) => dist2(point, a.lat, a.lng) - dist2(point, b.lat, b.lng))[0];
        let next: GeoPlace = { ...valueRef.current, latlng: point };
        if (wilaya) {
          const list = wilaya.id === valueRef.current.wilayaCode && communes.length ? communes : await loadCommunes(wilaya.id);
          const commune = [...list].sort((a, b) => dist2(point, a.lat, a.lng) - dist2(point, b.lat, b.lng))[0];
          next = {
            ...next,
            wilayaCode: wilaya.id,
            wilayaName: wilaya.name,
            communeId: commune?.id ?? null,
            communeName: commune?.name ?? "",
          };
        }
        setLocating(false);
        onChange(next);
        setGpsMessage({ tone: "ok", text: t("located", { lat: point[0].toFixed(5), lng: point[1].toFixed(5) }) });
      },
      (err) => {
        setLocating(false);
        setGpsMessage({ tone: "error", text: err.code === err.PERMISSION_DENIED ? t("gpsDenied") : t("gpsFailed") });
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Select
          id={`${idPrefix}-wilaya`}
          label={t("wilaya")}
          value={value.wilayaCode ? String(value.wilayaCode) : ""}
          onChange={(e) => pickWilaya(e.target.value)}
          aria-invalid={invalidWilaya || undefined}
          aria-describedby={invalidWilaya ? STEP_ERROR_ID : undefined}
        >
          <option value="">{wilayas.length ? t("chooseWilaya") : t("loading")}</option>
          {value.wilayaCode && !wilayas.some((w) => w.id === value.wilayaCode) && (
            <option value={value.wilayaCode}>{value.wilayaName || value.wilayaCode}</option>
          )}
          {wilayas.map((w) => (
            <option key={w.id} value={w.id}>
              {`${String(w.id).padStart(2, "0")} - ${w.name}`}
            </option>
          ))}
        </Select>
        <Select
          id={`${idPrefix}-commune`}
          label={t("commune")}
          value={value.communeId ? String(value.communeId) : ""}
          onChange={(e) => pickCommune(e.target.value)}
          disabled={!value.wilayaCode || loadingCommunes}
          aria-invalid={invalidCommune || undefined}
          aria-describedby={invalidCommune ? STEP_ERROR_ID : undefined}
        >
          <option value="">
            {!value.wilayaCode ? t("chooseWilayaFirst") : loadingCommunes ? t("loading") : t("chooseCommune")}
          </option>
          {value.communeId && !communes.some((c) => c.id === value.communeId) && (
            <option value={value.communeId}>{value.communeName || value.communeId}</option>
          )}
          {communes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>

      {loadError && (
        <p role="alert" className="text-meta font-medium text-accent-700">
          {t("loadFailed")}
        </p>
      )}

      {allowCurrentLocation && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={locating}
            onClick={useCurrentLocation}
            leadingIcon={<BrandPinIcon size={16} aria-hidden="true" />}
          >
            {t("useLocation")}
          </Button>
          {gpsMessage && (
            <p
              role={gpsMessage.tone === "error" ? "alert" : "status"}
              className={gpsMessage.tone === "error" ? "text-meta font-medium text-accent-700" : "text-meta text-primary-600"}
            >
              {gpsMessage.text}
            </p>
          )}
        </div>
      )}

      {showMap && value.latlng && (
        <div className="relative isolate h-56 overflow-hidden rounded-2xl bg-tertiary-100 shadow-e1">
          <LocationMap center={value.latlng} />
        </div>
      )}
    </div>
  );
}
