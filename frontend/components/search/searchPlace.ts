/**
 * The "Where" of the search bar and how it travels in the search URL.
 *
 * - text:    `destination=<text>` (popular destination or free text, as before);
 * - commune: `commune=<id>&destination=<label>` (any of the 1,541 communes);
 * - wilaya:  `wilaya=<code>&destination=<label>` (any of the 69 wilayas);
 * - near:    `lat=<lat>&lng=<lng>&radius=<km>` (browser geolocation).
 *
 * `destination` stays the visible label so titles and the bar summary keep
 * working; the ids are what the backend filters on (apps/catalog, apps/trips).
 */

export interface WilayaHit {
  code: number;
  name: string;
}

export interface CommuneHit {
  id: number;
  name: string;
  wilayaCode: number;
  wilayaName: string;
}

export interface PlaceHits {
  wilayas: WilayaHit[];
  communes: CommuneHit[];
}

export type SearchPlace =
  | { kind: "text"; label: string }
  | { kind: "commune"; id: number; label: string; wilayaCode?: number }
  | { kind: "wilaya"; code: number; label: string }
  | { kind: "near"; lat: number; lng: number; radiusKm: number };

/** Radius of a "near me" search, in km (the backend accepts 1 to 500). */
export const NEAR_RADIUS_KM = 50;

const int = (v: unknown, min: number, max: number) => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};
const coord = (v: unknown, limit: number) => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : undefined;
};
const first = (v: unknown) => (Array.isArray(v) ? v[0] : v);

/** The place of a search URL (`get` reads one query parameter). */
export function placeFromParams(get: (key: string) => unknown): SearchPlace | null {
  const lat = coord(first(get("lat")), 90);
  const lng = coord(first(get("lng")), 180);
  if (lat !== undefined && lng !== undefined) {
    const radiusKm = int(first(get("radius")), 1, 500) ?? NEAR_RADIUS_KM;
    return { kind: "near", lat, lng, radiusKm };
  }
  const destination = String(first(get("destination")) ?? "").trim();
  const commune = int(first(get("commune")), 1, 10_000_000);
  if (commune) return { kind: "commune", id: commune, label: destination };
  const wilaya = int(first(get("wilaya")), 1, 69);
  if (wilaya) return { kind: "wilaya", code: wilaya, label: destination };
  return destination ? { kind: "text", label: destination } : null;
}

/** Query parameters of a place, for the search URL. */
export function placeToQuery(place: SearchPlace | null): Record<string, string> {
  if (!place) return {};
  switch (place.kind) {
    case "near":
      return { lat: place.lat.toFixed(5), lng: place.lng.toFixed(5), radius: String(place.radiusKm) };
    case "commune":
      return { commune: String(place.id), ...(place.label ? { destination: place.label } : {}) };
    case "wilaya":
      return { wilaya: String(place.code), ...(place.label ? { destination: place.label } : {}) };
    default:
      return place.label ? { destination: place.label } : {};
  }
}

/** Every URL key a place may use (to clear an old place before writing a new one). */
export const PLACE_KEYS = ["destination", "commune", "wilaya", "lat", "lng", "radius"] as const;

/** Label shown in the field (the near case is translated by the caller). */
export function placeLabel(place: SearchPlace | null): string {
  if (!place || place.kind === "near") return "";
  return place.label;
}

/** `yyyy-MM-dd` of a local calendar day (not UTC, so 3 Dec stays 3 Dec in Algeria). */
export function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Days of a `dates=2026-12-03,2026-12-06` parameter (valid days, sorted, at most 31). */
export function parseDays(raw: unknown): Date[] {
  const value = String(first(raw) ?? "");
  const days = value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))
    .map((s) => {
      const [y, m, d] = s.split("-").map(Number);
      const date = new Date(y, m - 1, d);
      return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
    })
    .filter((d): d is Date => d !== null)
    .sort((a, b) => a.getTime() - b.getTime());
  const unique = days.filter((d, i) => i === 0 || dayKey(d) !== dayKey(days[i - 1]));
  return unique.slice(0, 31);
}

/** Value of the `dates` parameter. */
export function formatDays(days: Date[]): string {
  return days.map(dayKey).join(",");
}
