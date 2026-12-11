import { getSessionUser } from "@/lib/server/session";
import { redirect } from "next/navigation";
import { isVerticalEnabled } from "@/lib/verticals";
import { getListings } from "@/lib/data/listings";
import { SearchParams } from "@/types";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { localeAlternates, OG_LOCALE } from "@/lib/site";
import SearchResultsClient from "@/components/search/SearchResultsClient";
import BackendWakeNotice from "@/components/BackendWakeNotice";
import { isBackendWaking } from "@/lib/api/client";
import {
  hasSideFilters,
  listingFilterQuery,
  parseSideFilters,
  scopeFilters,
  toFacet,
  toTripFacet,
  tripFilterQuery,
  verticalOf,
} from "@/components/search/searchFacets";

import { getTrips } from "@/lib/data/trips";

interface SearchPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams & {
    instantBook?: string;
    isGuestFavorite?: string;
    propertyType?: string;
    amenities?: string;
    wilayas?: string;
    communes?: string;
    roomCount?: string;
    pets?: string;
    minRating?: string;
    duration?: string;
    months?: string;
    /** Search bar place (components/search/searchPlace.ts): commune id, wilaya code or a point. */
    commune?: string;
    wilaya?: string;
    lat?: string;
    lng?: string;
    radius?: string;
    /** Experiences: separate days, "2026-12-03,2026-12-06". */
    dates?: string;
  }>;
}

export async function generateMetadata(props: SearchPageProps): Promise<Metadata> {
  const searchParams = await props.searchParams;
  const params = await props.params;

  const {
    locale
  } = params;

  const t = await getTranslations({ locale, namespace: "search" });
  const destination = searchParams.destination?.trim();
  const title = destination ? t("meta.titleIn", { place: destination }) : t("meta.title");
  // Only the bare /search page is indexable; filtered variations are noindex (canonical points to /search).
  const isFiltered = Object.values(searchParams || {}).some((v) => v !== undefined && v !== "");
  return {
    title,
    description: t("meta.description"),
    alternates: localeAlternates(locale, "/search"),
    openGraph: {
      title,
      description: t("meta.description"),
      locale: OG_LOCALE[locale] ?? "en_US",
      type: "website",
    },
    ...(isFiltered ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function SearchPage(props: SearchPageProps) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  // A kind switched off for now (lib/verticals.ts) in an old link: same search, every visible kind.
  if (!isVerticalEnabled(searchParams.vertical)) {
    const rest = new URLSearchParams();
    for (const [key, value] of Object.entries(searchParams as Record<string, unknown>)) {
      if (key !== "vertical" && typeof value === "string" && value) rest.set(key, value);
    }
    const query = rest.toString();
    redirect(`/${params.locale}/search${query ? `?${query}` : ""}`);
  }
  // Filter bar of the vertical: only its own filters apply (searchFacets.FILTERS_BY_VERTICAL).
  const filters = scopeFilters(parseSideFilters((key) => (searchParams as Record<string, unknown>)[key]), searchParams.vertical);
  const isTrips = searchParams.vertical === "trip";
  const sideless = {
    ...searchParams,
    minPrice: undefined,
    maxPrice: undefined,
    propertyType: undefined,
    amenities: undefined,
    instantBook: undefined,
    // Guests and pets are counted by the filter bar too (home): the pool leaves them out.
    guests: undefined,
    pets: undefined,
  };
  const tripSearch = {
    destination: searchParams.destination,
    commune: searchParams.commune,
    wilaya: searchParams.wilaya,
    lat: searchParams.lat,
    lng: searchParams.lng,
    radius: searchParams.radius,
    startDate: searchParams.startDate,
    endDate: searchParams.endDate,
  };
  // The results: the same search with the filter bar applied by the API (catalog/vertical_filters.py).
  const filteredTrips = isTrips && hasSideFilters(filters) ? getTrips({ ...tripSearch, filterQuery: tripFilterQuery(filters) }) : null;
  const filteredListings =
    !isTrips && (hasSideFilters(filters) || filters.guests || filters.pets)
      ? getListings({ ...sideless, guests: filters.guests, pets: filters.pets, filterQuery: listingFilterQuery(filters, searchParams.vertical) })
      : null;

  // The base search (destination, dates, vertical) without the filter bar: it is the facet
  // pool the sidebar counts from (and the results when no filter is on).
  // `allVerticals` is the same search across every category, for the category counts.
  const [currentUser, pool, allVerticals, baseTrips] = await Promise.all([
    getSessionUser(),
    getListings(sideless),
    searchParams.vertical ? getListings({ ...sideless, vertical: undefined }) : null,
    getTrips(tripSearch),
  ]);

  const facets = pool.map(toFacet);
  const tripFacets = baseTrips.map(toTripFacet);
  const listings = (await filteredListings) ?? pool;
  const trips = (await filteredTrips) ?? baseTrips;

  const categoryCounts: Record<string, number> = { all: 0, home: 0, hotel: 0, experience: 0, vehicle: 0, trip: baseTrips.length };
  for (const l of allVerticals ?? pool) {
    categoryCounts.all += 1;
    categoryCounts[verticalOf(l)] = (categoryCounts[verticalOf(l)] ?? 0) + 1;
  }

  return (
    <div className="min-h-[100dvh] flex flex-col bg-darnaBg">
      {isBackendWaking() && <BackendWakeNotice />}
      <SearchResultsClient
        listings={listings}
        trips={trips}
        currentUser={currentUser}
        destination={searchParams.destination}
        activeVertical={searchParams.vertical}
        facets={facets}
        tripFacets={tripFacets}
        categoryCounts={categoryCounts}
      />
    </div>
  );
}
