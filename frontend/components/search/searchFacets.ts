import { create } from "zustand";
import type { Listing, ListingVertical, Trip } from "@/types";
import { locatePlace } from "@/lib/algeria";
import { isExperienceType, isTripType } from "@/lib/catalog-types";

/**
 * Filter bar of /search, one per vertical (home, hotel, experience, vehicle, trip).
 *
 * - `FILTERS_BY_VERTICAL` says which filter groups a vertical shows; `scopeFilters` drops
 *   the others (a link or a vertical switch never applies a filter the bar does not show).
 * - `parseSideFilters` reads them from the URL, `listingFilterQuery` / `tripFilterQuery`
 *   turn them into the API query (backend catalog/vertical_filters.py filters the results).
 * - `toFacet` / `toTripFacet` keep the facts each filter counts on, so the sidebar and the
 *   filter modal show a count per option without another request. `matchesListing` and
 *   `matchesTrip` mirror the backend rules for those counts.
 */
export interface ListingFacet {
  price: number;
  vertical: ListingVertical;
  /** Lower-cased subtype ("villa", "suv / 4x4"). */
  type: string;
  /** Subtype as written by the host, for display ("SUV / 4x4"). */
  rawType: string;
  /** Property type slug from the API ("villa", "suv_4x4"). */
  propertyType?: string;
  businessCategory?: string;
  /** Feature slugs: amenities, room amenities and hotel services ("air_conditioning", "spa"). */
  features: string[];
  units: string[];
  wilaya?: number;
  commune?: string;
  guests: number;
  maxPets: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  rating: number;
  instant: boolean;
  cancellation?: string;
  topHost: boolean;
  smoking: boolean;
  stars: number;
  board?: string;
  distanceKm?: number;
  transmission?: string;
  fuel?: string;
  seats: number;
  vehicleClass?: string;
  driver?: string;
  delivery: boolean;
  unlimitedKm: boolean;
  driverMinAge?: number;
  deposit?: number;
  hours: number;
  timesOfDay: string[];
  /** Language codes ("fr", "ar"). */
  languages: string[];
  privateOnly: boolean;
  accessible: boolean;
  maxGroup: number;
  /** Canonical experience type id (EXPERIENCE_TYPES), experiences only. */
  expType?: string;
}

export interface TripFacet {
  price: number;
  wilaya?: number;
  commune?: string;
  days: number;
  /** Departure months (1 to 12). */
  months: number[];
  rating: number;
  group: number;
  agency?: string;
  agencyId?: string;
  licensed: boolean;
  difficulty?: string;
  /** transport, accommodation, meals: what the price includes. */
  included: string[];
  /** Canonical trip type id (TRIP_TYPES). */
  tripType?: string;
}

const normText = (v: string) => v.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
const slugOf = (v: string) => normText(v).replace(/ /g, "_");

/** Same rules as lib/data/listings (vertical filter). */
export function verticalOf(l: Pick<Listing, "category" | "businessCategory" | "type">): ListingVertical {
  const type = (l.type || "").toLowerCase();
  if (l.businessCategory === "hotel" || l.businessCategory === "hostel" || l.category === "hotel" || type.includes("hotel") || type.includes("hostel")) {
    return "hotel";
  }
  return l.category;
}

/** Hotel services that count as a feature of the same name (backend SERVICE_KIND_BY_FEATURE). */
const FEATURE_BY_SERVICE: Record<string, string> = { parking: "free_parking" };

const LANGUAGE_CODES: Record<string, string> = {
  arabic: "ar",
  french: "fr",
  english: "en",
  spanish: "es",
  german: "de",
  italian: "it",
  kabyle: "kab",
  tamazight: "ber",
};
const langCode = (v: string) => LANGUAGE_CODES[v.toLowerCase()] ?? v.toLowerCase();

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

export function toFacet(l: Listing): ListingFacet {
  const place = locatePlace(l);
  // The API gives the wilaya code of the commune; the local table only knows a few communes.
  if (l.wilayaCode) place.wilaya = l.wilayaCode;
  if (l.commune) place.commune = l.commune;
  const facts = l.searchFacts ?? {};
  const attrs = l.attributes ?? {};
  return {
    price: l.price,
    vertical: verticalOf(l),
    type: (l.type || "").toLowerCase(),
    rawType: l.type || "",
    propertyType: l.propertyTypeSlug,
    businessCategory: l.businessCategory,
    features: Array.from(
      new Set([
        ...(l.amenities || []),
        ...(facts.roomAmenities || []),
        ...(l.roomTypes || []).flatMap((r) => r.amenities || []),
        ...(facts.services || []).flatMap((s) => [s, FEATURE_BY_SERVICE[s] ?? s]),
      ].map(slugOf))
    ),
    units: Array.from(new Set([...(l.roomTypes || []).map((r) => r.bookingUnit || ""), ...(facts.roomKinds || [])])).filter(Boolean),
    wilaya: place.wilaya,
    commune: place.commune,
    guests: l.guestCount ?? 0,
    maxPets: l.maxPets ?? 0,
    bedrooms: l.bedroomCount ?? l.roomCount ?? 0,
    beds: facts.beds ?? 0,
    bathrooms: l.bathroomCount ?? 0,
    rating: l.rating ?? 0,
    instant: Boolean(l.instantBook || l.bookingApprovalMode === "instant"),
    cancellation: l.cancellationPolicy,
    topHost: Boolean(facts.topHost),
    smoking: attrs.smoking_allowed === true,
    stars: l.hotelStarRating ?? 0,
    board: str(attrs.board),
    distanceKm: facts.distanceCenterKm ?? undefined,
    transmission: l.transmission,
    fuel: l.fuelType,
    seats: l.seats ?? 0,
    vehicleClass: str(attrs.vehicle_class) ?? VEHICLE_CLASS_BY_TYPE[l.propertyTypeSlug ?? ""],
    driver: str(attrs.driver),
    delivery: attrs.delivery === true,
    unlimitedKm: Boolean(facts.unlimitedMileage),
    driverMinAge: facts.driverMinAge ?? undefined,
    deposit: facts.deposit ?? undefined,
    hours: l.durationHours ?? 0,
    timesOfDay: facts.timesOfDay ?? [],
    languages: (l.experienceLanguages ?? []).map(langCode),
    privateOnly: attrs.private === true,
    accessible: attrs.wheelchair_accessible === true,
    maxGroup: l.groupSize ?? 0,
    expType: l.category === "experience" && isExperienceType(l.experienceType) ? l.experienceType : undefined,
  };
}

export function toTripFacet(t: Trip): TripFacet {
  const months = new Set<number>();
  for (const d of t.departureDates ?? []) {
    const month = Number(String(d).slice(5, 7));
    if (month >= 1 && month <= 12) months.add(month);
  }
  const place = locatePlace(t);
  if (t.wilayaCode) place.wilaya = t.wilayaCode;
  if (t.commune) place.commune = t.commune;
  const attrs = t.attributes ?? {};
  return {
    price: t.pricePerPerson,
    wilaya: place.wilaya,
    commune: place.commune,
    days: t.durationDays,
    months: Array.from(months),
    rating: t.rating ?? 0,
    group: t.maxGroupSize,
    agency: t.organization?.name,
    agencyId: t.hostAccountId,
    licensed: Boolean(t.licensedAgency),
    difficulty: str(attrs.difficulty),
    included: TRIP_INCLUDED.filter((k) => attrs[`${k}_included`] === true),
    tripType: isTripType(t.tripType) ? t.tripType : undefined,
  };
}

interface SearchFacetsStore {
  pool: ListingFacet[];
  tripPool: TripFacet[];
  setPool: (pool: ListingFacet[], tripPool?: TripFacet[]) => void;
}

export const useSearchFacets = create<SearchFacetsStore>((set) => ({
  pool: [],
  tripPool: [],
  setPool: (pool, tripPool = []) => set({ pool, tripPool }),
}));

/* ------------------------------------------------------------------ Options (ids shared with the backend) */

export type VerticalKey = "all" | "home" | "hotel" | "experience" | "vehicle" | "trip";

export function verticalKey(v?: string | null): VerticalKey {
  return v === "home" || v === "hotel" || v === "experience" || v === "vehicle" || v === "trip" ? v : "all";
}

/** Amenity filter keys (label keys in `amenities`) and the backend feature slug each one sends. */
export const AMENITY_SLUGS: Record<string, string> = {
  wifi: "wifi",
  airConditioning: "air_conditioning",
  heating: "heating",
  kitchen: "kitchen",
  washer: "washing_machine",
  tv: "tv",
  freeParking: "free_parking",
  pool: "pool",
  seaView: "sea_view",
  beachAccess: "beach_access",
  garden: "garden",
  balcony: "balcony",
  elevator: "elevator",
  familyFriendly: "family_friendly",
  breakfast: "breakfast",
  spa: "spa",
  gym: "gym",
  restaurant: "restaurant",
  airportTransfer: "airport_transfer",
  gps: "gps",
};

/** Amenities offered per vertical, in display order. */
export const AMENITIES_BY_VERTICAL: Partial<Record<VerticalKey, string[]>> = {
  home: ["wifi", "airConditioning", "heating", "kitchen", "washer", "freeParking", "pool", "seaView", "beachAccess", "tv", "balcony", "garden", "elevator", "familyFriendly"],
  hotel: ["wifi", "airConditioning", "pool", "spa", "restaurant", "freeParking", "gym", "elevator", "seaView", "beachAccess", "airportTransfer", "familyFriendly"],
  vehicle: ["airConditioning", "gps", "wifi"],
};

/** Older URL values (labels) still found in shared links. */
const LEGACY_AMENITY: Record<string, string> = {
  "air conditioning": "airConditioning",
  "sea view": "seaView",
  "free parking": "freeParking",
  "washing machine": "washer",
};

export const amenitySlug = (key: string) => AMENITY_SLUGS[key] ?? AMENITY_SLUGS[LEGACY_AMENITY[normText(key)] ?? ""] ?? slugOf(key);

export function hasAmenity(f: Pick<ListingFacet, "features">, key: string): boolean {
  return f.features.includes(amenitySlug(key));
}

/** Home property types (backend PropertyType slugs, vertical home). */
export const HOME_TYPES = ["apartment", "house", "villa", "studio", "traditional_house"] as const;
export const HOTEL_KINDS = ["hotel", "hostel"] as const;
export const ROOM_KINDS = ["private", "dorm"] as const;
export const BOARD_TYPES = ["room_only", "breakfast", "half_board", "full_board", "all_inclusive"] as const;
export const DISTANCES_KM = [1, 3, 5, 10] as const;
export const TIMES_OF_DAY = ["morning", "afternoon", "evening"] as const;
export const VEHICLE_CLASSES = ["economy", "compact", "sedan", "suv", "4x4", "van", "minibus", "luxury"] as const;
export const DRIVER_OPTIONS = ["without", "with"] as const;
export const DRIVER_AGES = [21, 23, 25] as const;
/** Most security deposit, DZD (0 = no deposit). */
export const DEPOSITS = [0, 20000, 50000, 100000] as const;
export const DIFFICULTIES = ["easy", "moderate", "challenging"] as const;
export const TRIP_INCLUDED = ["transport", "accommodation", "meals"] as const;
/** Vehicle property types that already say the class (backend VEHICLE_CLASS_BY_PROPERTY_TYPE). */
const VEHICLE_CLASS_BY_TYPE: Record<string, string> = { suv_4x4: "4x4", van: "van" };

export const DURATION_BUCKETS = [
  { id: "1-3", min: 1, max: 3 },
  { id: "4-7", min: 4, max: 7 },
  { id: "8-14", min: 8, max: 14 },
  { id: "15+", min: 15, max: Infinity },
] as const;

/** Experience lengths; `minutes` is the range sent to the API (`duration_minutes`). */
export const EXPERIENCE_LENGTHS = [
  { id: "upTo4h", min: 0, max: 4, minutes: "0-240" },
  { id: "halfDay", min: 4.01, max: 12, minutes: "241-720" },
  { id: "multiDay", min: 12.01, max: Infinity, minutes: "721-" },
] as const;

/* ------------------------------------------------------------------ Filters */

/** Side filters as they live in the URL (lists are comma separated). */
export interface SideFilters {
  wilayas: number[];
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  instant: boolean;
  freeCancel: boolean;
  topHost: boolean;
  /** Search bar values, also offered in the home bar; never reset by a vertical switch. */
  guests?: number;
  pets?: number;
  // home
  /** Home property type slugs, any of them (`propertyType=villa,apartment`). */
  types: string[];
  minBedrooms?: number;
  minBeds?: number;
  minBathrooms?: number;
  /** All of them (keys of AMENITY_SLUGS). */
  amenities: string[];
  smoking: boolean;
  // hotel
  hotelKinds: string[];
  minStars?: number;
  roomKinds: string[];
  boards: string[];
  maxDistance?: number;
  // experience
  expTypes: string[];
  expLengths: string[];
  timesOfDay: string[];
  /** Language codes. */
  languages: string[];
  privateOnly: boolean;
  accessible: boolean;
  /** Experiences: group of at least N; trips: group up to at least N. */
  minGroup?: number;
  // vehicle
  vehicleClasses: string[];
  transmissions: string[];
  fuels: string[];
  minSeats?: number;
  drivers: string[];
  unlimitedKm: boolean;
  delivery: boolean;
  driverAge?: number;
  /** Most deposit in DZD; 0 = no deposit. */
  maxDeposit?: number;
  // trip
  tripTypes: string[];
  durations: string[];
  months: number[];
  difficulties: string[];
  included: string[];
  licensedAgency: boolean;
  /** Agency host account ids. */
  agencies: string[];
}

export type FilterGroup =
  | "wilayas"
  | "price"
  | "rating"
  | "instant"
  | "freeCancel"
  | "topHost"
  | "guests"
  | "pets"
  | "types"
  | "bedrooms"
  | "beds"
  | "bathrooms"
  | "amenities"
  | "smoking"
  | "hotelKinds"
  | "stars"
  | "roomKinds"
  | "boards"
  | "distance"
  | "expTypes"
  | "expLengths"
  | "timesOfDay"
  | "languages"
  | "privateOnly"
  | "accessible"
  | "group"
  | "vehicleClasses"
  | "transmissions"
  | "fuels"
  | "seats"
  | "drivers"
  | "unlimitedKm"
  | "delivery"
  | "driverAge"
  | "deposit"
  | "tripTypes"
  | "durations"
  | "months"
  | "difficulties"
  | "included"
  | "licensedAgency"
  | "agencies";

export type ParamGroup = Exclude<FilterGroup, "price">;

/** URL parameter of each group (price uses minPrice and maxPrice). */
export const FILTER_PARAMS: Record<ParamGroup, string> = {
  wilayas: "wilayas",
  rating: "minRating",
  instant: "instantBook",
  freeCancel: "freeCancellation",
  topHost: "topHost",
  guests: "guests",
  pets: "pets",
  types: "propertyType",
  bedrooms: "roomCount",
  beds: "beds",
  bathrooms: "bathroomCount",
  amenities: "amenities",
  smoking: "smoking",
  hotelKinds: "hotelType",
  stars: "stars",
  roomKinds: "roomKind",
  boards: "board",
  distance: "maxDistance",
  expTypes: "expType",
  expLengths: "expLength",
  timesOfDay: "timeOfDay",
  languages: "lang",
  privateOnly: "private",
  accessible: "accessible",
  group: "groupSize",
  vehicleClasses: "vehicleClass",
  transmissions: "transmission",
  fuels: "fuel",
  seats: "seats",
  drivers: "driver",
  unlimitedKm: "unlimitedKm",
  delivery: "delivery",
  driverAge: "driverAge",
  deposit: "maxDeposit",
  tripTypes: "tripType",
  durations: "duration",
  months: "months",
  difficulties: "difficulty",
  included: "included",
  licensedAgency: "licensedAgency",
  agencies: "agency",
};

/** Search bar values: applied everywhere, never cleared by the filter bar's vertical switch. */
export const GLOBAL_GROUPS: FilterGroup[] = ["guests", "pets"];

/** Filter groups each vertical's bar shows (and applies). Order is not the display order. */
export const FILTERS_BY_VERTICAL: Record<VerticalKey, FilterGroup[]> = {
  all: ["wilayas", "price", "rating", "instant", "freeCancel"],
  home: [
    "wilayas", "price", "types", "bedrooms", "beds", "bathrooms", "guests", "pets", "amenities", "instant",
    "freeCancel", "smoking", "topHost", "rating",
  ],
  hotel: ["wilayas", "price", "hotelKinds", "stars", "roomKinds", "boards", "amenities", "distance", "freeCancel", "instant", "rating"],
  experience: [
    "wilayas", "price", "expTypes", "expLengths", "timesOfDay", "languages", "privateOnly", "group", "accessible",
    "instant", "freeCancel", "rating",
  ],
  vehicle: [
    "wilayas", "price", "vehicleClasses", "transmissions", "fuels", "seats", "drivers", "amenities", "unlimitedKm",
    "delivery", "driverAge", "deposit", "instant", "freeCancel", "rating",
  ],
  trip: ["wilayas", "price", "tripTypes", "durations", "months", "group", "difficulties", "included", "licensedAgency", "agencies", "rating"],
};

export const appliesTo = (vertical: string | null | undefined, group: FilterGroup) =>
  GLOBAL_GROUPS.includes(group) || FILTERS_BY_VERTICAL[verticalKey(vertical)].includes(group);

/** URL params to clear when moving to `next` vertical: every filter group the new bar does not show. */
export function paramsToReset(next: string | null | undefined): Record<string, undefined> {
  const out: Record<string, undefined> = {};
  for (const [group, param] of Object.entries(FILTER_PARAMS) as [ParamGroup, string][]) {
    if (!appliesTo(next, group)) out[param] = undefined;
  }
  // The price scale changes with the vertical (per night, per day, per person).
  return { ...out, minPrice: undefined, maxPrice: undefined };
}

/** URL params that clear the whole filter bar (the search bar's guests and pets stay). */
export function clearAllParams(): Record<string, undefined> {
  const out: Record<string, undefined> = { minPrice: undefined, maxPrice: undefined };
  for (const [group, param] of Object.entries(FILTER_PARAMS) as [ParamGroup, string][]) {
    if (!GLOBAL_GROUPS.includes(group)) out[param] = undefined;
  }
  return out;
}

const list = (v: unknown) =>
  (Array.isArray(v) ? v.join(",") : typeof v === "string" ? v : "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const num = (v: unknown) => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};
/** Like `num` but 0 is a value (deposit 0 = no deposit). */
const num0 = (v: unknown) => {
  const raw = Array.isArray(v) ? v[0] : v;
  if (raw === undefined || raw === null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const flag = (v: unknown) => (Array.isArray(v) ? v[0] : v) === "true";
const oneOf = <T extends string>(values: readonly T[]) => (v: string): v is T => (values as readonly string[]).includes(v);

/** Reads the side filters from search params (server `searchParams` object or a getter). */
export function parseSideFilters(get: (key: string) => unknown): SideFilters {
  const p = (g: ParamGroup) => get(FILTER_PARAMS[g]);
  return {
    wilayas: list(p("wilayas")).map(Number).filter((n) => n >= 1 && n <= 69),
    minPrice: num(get("minPrice")),
    maxPrice: num(get("maxPrice")),
    minRating: num(p("rating")),
    instant: flag(p("instant")),
    freeCancel: flag(p("freeCancel")),
    topHost: flag(p("topHost")),
    guests: num(p("guests")),
    pets: num(p("pets")),
    types: list(p("types")).filter(oneOf(HOME_TYPES)),
    minBedrooms: num(p("bedrooms")),
    minBeds: num(p("beds")),
    minBathrooms: num(p("bathrooms")),
    amenities: list(p("amenities")),
    smoking: flag(p("smoking")),
    hotelKinds: list(p("hotelKinds")).filter(oneOf(HOTEL_KINDS)),
    minStars: num(p("stars")),
    roomKinds: list(p("roomKinds")).filter(oneOf(ROOM_KINDS)),
    boards: list(p("boards")).filter(oneOf(BOARD_TYPES)),
    maxDistance: num(p("distance")),
    expTypes: list(p("expTypes")).filter(isExperienceType),
    expLengths: list(p("expLengths")).filter((id) => EXPERIENCE_LENGTHS.some((b) => b.id === id)),
    timesOfDay: list(p("timesOfDay")).filter(oneOf(TIMES_OF_DAY)),
    languages: list(p("languages")).map(langCode),
    privateOnly: flag(p("privateOnly")),
    accessible: flag(p("accessible")),
    minGroup: num(p("group")),
    vehicleClasses: list(p("vehicleClasses")).filter(oneOf(VEHICLE_CLASSES)),
    transmissions: list(p("transmissions")).filter(oneOf(["manual", "automatic"] as const)),
    fuels: list(p("fuels")).filter(oneOf(["petrol", "diesel", "hybrid", "electric", "lpg"] as const)),
    minSeats: num(p("seats")),
    drivers: list(p("drivers")).filter(oneOf(DRIVER_OPTIONS)),
    unlimitedKm: flag(p("unlimitedKm")),
    delivery: flag(p("delivery")),
    driverAge: num(p("driverAge")),
    maxDeposit: num0(p("deposit")),
    tripTypes: list(p("tripTypes")).filter(isTripType),
    durations: list(p("durations")).filter((id) => DURATION_BUCKETS.some((b) => b.id === id)),
    months: list(p("months")).map(Number).filter((m) => m >= 1 && m <= 12),
    difficulties: list(p("difficulties")).filter(oneOf(DIFFICULTIES)),
    included: list(p("included")).filter(oneOf(TRIP_INCLUDED)),
    licensedAgency: flag(p("licensedAgency")),
    agencies: list(p("agencies")),
  };
}

const EMPTY: SideFilters = parseSideFilters(() => undefined);

/** Field(s) of SideFilters behind each group. */
const GROUP_FIELDS: Record<FilterGroup, (keyof SideFilters)[]> = {
  wilayas: ["wilayas"],
  price: ["minPrice", "maxPrice"],
  rating: ["minRating"],
  instant: ["instant"],
  freeCancel: ["freeCancel"],
  topHost: ["topHost"],
  guests: ["guests"],
  pets: ["pets"],
  types: ["types"],
  bedrooms: ["minBedrooms"],
  beds: ["minBeds"],
  bathrooms: ["minBathrooms"],
  amenities: ["amenities"],
  smoking: ["smoking"],
  hotelKinds: ["hotelKinds"],
  stars: ["minStars"],
  roomKinds: ["roomKinds"],
  boards: ["boards"],
  distance: ["maxDistance"],
  expTypes: ["expTypes"],
  expLengths: ["expLengths"],
  timesOfDay: ["timesOfDay"],
  languages: ["languages"],
  privateOnly: ["privateOnly"],
  accessible: ["accessible"],
  group: ["minGroup"],
  vehicleClasses: ["vehicleClasses"],
  transmissions: ["transmissions"],
  fuels: ["fuels"],
  seats: ["minSeats"],
  drivers: ["drivers"],
  unlimitedKm: ["unlimitedKm"],
  delivery: ["delivery"],
  driverAge: ["driverAge"],
  deposit: ["maxDeposit"],
  tripTypes: ["tripTypes"],
  durations: ["durations"],
  months: ["months"],
  difficulties: ["difficulties"],
  included: ["included"],
  licensedAgency: ["licensedAgency"],
  agencies: ["agencies"],
};

/** The filters with every group the vertical's bar does not show cleared. */
export function scopeFilters(f: SideFilters, vertical: string | null | undefined): SideFilters {
  const out = { ...f } as Record<keyof SideFilters, unknown>;
  for (const [group, fields] of Object.entries(GROUP_FIELDS) as [FilterGroup, (keyof SideFilters)[]][]) {
    if (appliesTo(vertical, group)) continue;
    for (const k of fields) out[k] = EMPTY[k];
  }
  return out as unknown as SideFilters;
}

/** Number of active filters of the vertical's bar (each ticked option counts; search bar values do not). */
export function countSideFilters(f: SideFilters, vertical?: string | null): number {
  const s = vertical === undefined ? f : scopeFilters(f, vertical);
  let n = 0;
  for (const [group, fields] of Object.entries(GROUP_FIELDS) as [FilterGroup, (keyof SideFilters)[]][]) {
    if (GLOBAL_GROUPS.includes(group)) continue;
    if (group === "price") {
      n += s.minPrice || s.maxPrice ? 1 : 0;
      continue;
    }
    const v = s[fields[0]];
    if (Array.isArray(v)) n += v.length;
    else if (group === "deposit") n += v !== undefined ? 1 : 0;
    else if (v) n += 1;
  }
  return n;
}

export const hasSideFilters = (f: SideFilters, vertical?: string | null) => countSideFilters(f, vertical) > 0;

/* ------------------------------------------------------------------ API queries (backend names) */

type Query = Record<string, string | number | boolean>;
const csv = (v: (string | number)[]) => v.join(",");
const minor = (dzd: number) => Math.round(dzd * 100);

/**
 * GET /listings query of the bar's filters (backend catalog/vertical_filters.py and
 * selectors.search_listings). `guests` and `pets` go through the regular search params.
 */
export function listingFilterQuery(filters: SideFilters, vertical: string | null | undefined): Query {
  const f = scopeFilters(filters, vertical);
  const q: Query = {};
  if (f.wilayas.length) q.wilayas = csv(f.wilayas);
  if (f.minPrice) q.min_price_minor = minor(f.minPrice);
  if (f.maxPrice) q.max_price_minor = minor(f.maxPrice);
  if (f.minRating) q.min_rating = f.minRating;
  if (f.instant) q.instant = true;
  if (f.freeCancel) q.free_cancellation = true;
  if (f.topHost) q.top_host = true;
  if (f.types.length) q.property_type = csv(f.types);
  if (f.minBedrooms && f.minBedrooms > 1) q.bedrooms_min = f.minBedrooms;
  if (f.minBeds && f.minBeds > 1) q.beds_min = f.minBeds;
  if (f.minBathrooms && f.minBathrooms > 1) q.bathrooms_min = f.minBathrooms;
  if (f.amenities.length) q.features = csv(f.amenities.map(amenitySlug));
  if (f.smoking) q.smoking = true;
  if (f.hotelKinds.length) q.vertical = csv(f.hotelKinds);
  if (f.minStars) q.star_rating_min = f.minStars;
  if (f.roomKinds.length) q.room_kind = csv(f.roomKinds);
  if (f.boards.length) q.board = csv(f.boards);
  if (f.maxDistance) q.max_distance_km = f.maxDistance;
  if (f.expTypes.length) q.experience_type = csv(f.expTypes);
  if (f.expLengths.length) q.duration_minutes = csv(EXPERIENCE_LENGTHS.filter((b) => f.expLengths.includes(b.id)).map((b) => b.minutes));
  if (f.timesOfDay.length) q.time_of_day = csv(f.timesOfDay);
  if (f.languages.length) q.languages = csv(f.languages);
  if (f.privateOnly) q.private = true;
  if (f.minGroup) q.group_size = f.minGroup;
  if (f.accessible) q.accessible = true;
  if (f.vehicleClasses.length) q.vehicle_class = csv(f.vehicleClasses);
  if (f.transmissions.length) q.transmission = csv(f.transmissions);
  if (f.fuels.length) q.fuel = csv(f.fuels);
  if (f.minSeats) q.seats_min = f.minSeats;
  if (f.drivers.length) q.driver = csv(f.drivers);
  if (f.unlimitedKm) q.unlimited_mileage = true;
  if (f.delivery) q.delivery = true;
  if (f.driverAge) q.driver_age = f.driverAge;
  if (f.maxDeposit !== undefined) q.max_deposit_minor = minor(f.maxDeposit);
  return q;
}

/** GET /trips query of the bar's filters (backend trips.selectors.search_trips + vertical_filters). */
export function tripFilterQuery(filters: SideFilters): Query {
  const f = scopeFilters(filters, "trip");
  const q: Query = {};
  if (f.wilayas.length) q.wilayas = csv(f.wilayas);
  if (f.minPrice) q.min_price = minor(f.minPrice);
  if (f.maxPrice) q.max_price = minor(f.maxPrice);
  if (f.minRating) q.min_rating = f.minRating;
  if (f.tripTypes.length) q.trip_type = csv(f.tripTypes);
  if (f.durations.length) {
    q.duration_days = csv(DURATION_BUCKETS.filter((b) => f.durations.includes(b.id)).map((b) => (Number.isFinite(b.max) ? `${b.min}-${b.max}` : `${b.min}-`)));
  }
  if (f.months.length) q.departure_months = csv(f.months);
  if (f.minGroup) q.group_size = f.minGroup;
  if (f.difficulties.length) q.difficulty = csv(f.difficulties);
  if (f.included.length) q.included = csv(f.included);
  if (f.licensedAgency) q.licensed_agency = true;
  if (f.agencies.length) q.agencies = csv(f.agencies);
  return q;
}

/* ------------------------------------------------------------------ Matchers (option counts) */

/** Hotel vs hostel (and legacy type names). */
export function matchesType(f: Pick<ListingFacet, "type" | "businessCategory" | "units" | "propertyType">, type: string): boolean {
  const pt = type.toLowerCase();
  if (pt === "hotel") return f.businessCategory === "hotel" || (f.businessCategory !== "hostel" && f.type.includes("hotel"));
  if (pt === "hostel") return f.businessCategory === "hostel" || f.type.includes("hostel");
  return f.propertyType === pt;
}

type Skip = FilterGroup | FilterGroup[] | undefined;
const skipper = (skip: Skip) => {
  const set = new Set(Array.isArray(skip) ? skip : skip ? [skip] : []);
  return (g: FilterGroup) => !set.has(g);
};
const within = (value: number, min?: number, max?: number) => !(min && value < min) && !(max && value > max);

/** `skip` leaves groups out, which gives the count each option of those groups would reach. */
export function matchesListing(f: ListingFacet, filters: SideFilters, skip?: Skip): boolean {
  const applies = skipper(skip);
  const on = (g: FilterGroup) => applies(g);
  if (on("wilayas") && filters.wilayas.length && !(f.wilaya && filters.wilayas.includes(f.wilaya))) return false;
  if (on("price") && !within(f.price, filters.minPrice, filters.maxPrice)) return false;
  if (on("rating") && filters.minRating && f.rating < filters.minRating) return false;
  if (on("instant") && filters.instant && !f.instant) return false;
  if (on("freeCancel") && filters.freeCancel && f.cancellation !== "flexible") return false;
  if (on("topHost") && filters.topHost && !f.topHost) return false;
  if (on("guests") && filters.guests && filters.guests > 1 && f.guests < filters.guests) return false;
  if (on("pets") && filters.pets && f.maxPets < filters.pets) return false;
  if (on("types") && filters.types.length && !filters.types.some((t) => matchesType(f, t))) return false;
  if (on("bedrooms") && filters.minBedrooms && filters.minBedrooms > 1 && f.bedrooms < filters.minBedrooms) return false;
  if (on("beds") && filters.minBeds && filters.minBeds > 1 && f.beds < filters.minBeds) return false;
  if (on("bathrooms") && filters.minBathrooms && filters.minBathrooms > 1 && f.bathrooms < filters.minBathrooms) return false;
  if (on("amenities") && !filters.amenities.every((a) => hasAmenity(f, a))) return false;
  if (on("smoking") && filters.smoking && !f.smoking) return false;
  if (on("hotelKinds") && filters.hotelKinds.length && !filters.hotelKinds.some((k) => matchesType(f, k))) return false;
  if (on("stars") && filters.minStars && f.stars < filters.minStars) return false;
  if (on("roomKinds") && filters.roomKinds.length && !filters.roomKinds.some((k) => f.units.includes(k === "dorm" ? "bed" : "room"))) return false;
  if (on("boards") && filters.boards.length && !(f.board && filters.boards.includes(f.board))) return false;
  if (on("distance") && filters.maxDistance && !(f.distanceKm !== undefined && f.distanceKm <= filters.maxDistance)) return false;
  if (on("expTypes") && filters.expTypes.length && !(f.expType && filters.expTypes.includes(f.expType))) return false;
  if (on("expLengths") && filters.expLengths.length) {
    const ok = filters.expLengths.some((id) => {
      const b = EXPERIENCE_LENGTHS.find((x) => x.id === id);
      return b ? f.hours >= b.min && f.hours <= b.max : false;
    });
    if (!ok) return false;
  }
  if (on("timesOfDay") && filters.timesOfDay.length && !filters.timesOfDay.some((t) => f.timesOfDay.includes(t))) return false;
  if (on("languages") && filters.languages.length && !filters.languages.some((l) => f.languages.includes(l))) return false;
  if (on("privateOnly") && filters.privateOnly && !f.privateOnly) return false;
  if (on("group") && filters.minGroup && f.maxGroup < filters.minGroup) return false;
  if (on("accessible") && filters.accessible && !f.accessible) return false;
  if (on("vehicleClasses") && filters.vehicleClasses.length && !(f.vehicleClass && filters.vehicleClasses.includes(f.vehicleClass))) return false;
  if (on("transmissions") && filters.transmissions.length && !(f.transmission && filters.transmissions.includes(f.transmission))) return false;
  if (on("fuels") && filters.fuels.length && !(f.fuel && filters.fuels.includes(f.fuel))) return false;
  if (on("seats") && filters.minSeats && f.seats < filters.minSeats) return false;
  if (on("drivers") && filters.drivers.length && !(f.driver && (f.driver === "both" || filters.drivers.includes(f.driver)))) return false;
  if (on("unlimitedKm") && filters.unlimitedKm && !f.unlimitedKm) return false;
  if (on("delivery") && filters.delivery && !f.delivery) return false;
  if (on("driverAge") && filters.driverAge && !(f.driverMinAge !== undefined && f.driverMinAge <= filters.driverAge)) return false;
  if (on("deposit") && filters.maxDeposit !== undefined && (f.vertical !== "vehicle" || (f.deposit ?? 0) > filters.maxDeposit)) return false;
  return true;
}

export function matchesTrip(f: TripFacet, filters: SideFilters, skip?: Skip): boolean {
  const applies = skipper(skip);
  if (applies("wilayas") && filters.wilayas.length && !(f.wilaya && filters.wilayas.includes(f.wilaya))) return false;
  if (applies("price") && !within(f.price, filters.minPrice, filters.maxPrice)) return false;
  if (applies("tripTypes") && filters.tripTypes.length && !(f.tripType && filters.tripTypes.includes(f.tripType))) return false;
  if (applies("durations") && filters.durations.length) {
    const ok = filters.durations.some((id) => {
      const b = DURATION_BUCKETS.find((x) => x.id === id);
      return b ? f.days >= b.min && f.days <= b.max : false;
    });
    if (!ok) return false;
  }
  if (applies("months") && filters.months.length && !filters.months.some((m) => f.months.includes(m))) return false;
  if (applies("rating") && filters.minRating && f.rating < filters.minRating) return false;
  if (applies("group") && filters.minGroup && f.group < filters.minGroup) return false;
  if (applies("difficulties") && filters.difficulties.length && !(f.difficulty && filters.difficulties.includes(f.difficulty))) return false;
  if (applies("included") && !filters.included.every((i) => f.included.includes(i))) return false;
  if (applies("licensedAgency") && filters.licensedAgency && !f.licensed) return false;
  if (applies("agencies") && filters.agencies.length && !(f.agencyId && filters.agencies.includes(f.agencyId))) return false;
  return true;
}
