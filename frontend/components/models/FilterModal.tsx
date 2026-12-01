"use client";

import React, { useCallback, useId, useMemo, useTransition } from "react";
import { useRouter } from "@/navigation";
import { useSearchParams } from "next/navigation";
import qs from "query-string";
import { useTranslations } from "next-intl";
import { useFilterModal } from "@/hook/useFilterModal";
import { Button, Dialog, Sheet, IconButton, useIsPhone } from "@/components/ui";
import SearchFilterSidebar from "@/components/search/SearchFilterSidebar";
import {
  clearAllParams,
  countSideFilters,
  matchesListing,
  matchesTrip,
  parseSideFilters,
  scopeFilters,
  useSearchFacets,
  verticalKey,
} from "@/components/search/searchFacets";
import { BrandCloseIcon } from "@/components/icons";

/**
 * Filters for phones and tablets: kit Sheet on phones, kit Dialog from `sm` up. The body is
 * the same filter bar as the desktop sidebar (SearchFilterSidebar, `embedded`), so both show
 * exactly the filters of the vertical in the URL. Changes apply at once (the results update
 * behind the sheet); the footer clears the bar or closes with the live result count.
 */
export default function FilterModal() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isOpen = useFilterModal((s) => s.isOpen);
  const closeFilterModal = useFilterModal((s) => s.onClose);
  const pool = useSearchFacets((s) => s.pool);
  const tripPool = useSearchFacets((s) => s.tripPool);
  const isPhone = useIsPhone();
  const tCommon = useTranslations("common");
  const t = useTranslations("filters");
  const titleId = useId();
  const [isPending, startTransition] = useTransition();

  const vertical = searchParams?.get("vertical") || undefined;
  const vk = verticalKey(vertical);
  const isTrips = vk === "trip";
  const filters = useMemo(() => scopeFilters(parseSideFilters((k) => searchParams?.get(k)), vk), [searchParams, vk]);
  const activeCount = countSideFilters(filters);

  // Live count with the filters as they are in the URL (same matchers as the sidebar counts).
  const count = useMemo(() => {
    if (isTrips) return tripPool.length ? tripPool.filter((f) => matchesTrip(f, filters)).length : null;
    return pool.length ? pool.filter((f) => matchesListing(f, filters)).length : null;
  }, [isTrips, tripPool, pool, filters]);

  const updateQuery = useCallback(
    (patch: qs.StringifiableRecord) => {
      const updated: qs.StringifiableRecord = { ...(searchParams ? qs.parse(searchParams.toString()) : {}), ...patch };
      Object.keys(updated).forEach((k) => {
        if (updated[k] === undefined || updated[k] === null || updated[k] === "") delete updated[k];
      });
      startTransition(() => router.replace(qs.stringifyUrl({ url: "/search", query: updated }, { skipNull: true }), { scroll: false }));
    },
    [searchParams, router]
  );

  const body = (
    <SearchFilterSidebar isTrips={isTrips} vertical={vertical} onUpdate={updateQuery} facets={pool} tripFacets={tripPool} embedded />
  );

  const footer = (
    <div className="flex items-center justify-between gap-3">
      <Button
        variant="ghost"
        onClick={() => updateQuery({ ...clearAllParams(), selectedId: undefined })}
        disabled={activeCount === 0}
        className="-ms-3 underline underline-offset-4"
      >
        {tCommon("clearAll")}
      </Button>
      <Button variant="secondary" size="lg" onClick={closeFilterModal} loading={isPending} className="min-w-[10rem]">
        {count === null
          ? tCommon("showListings")
          : vk === "home" || vk === "hotel"
            ? t("showStays", { count })
            : t("showResults", { count })}
      </Button>
    </div>
  );

  if (isPhone) {
    return (
      <Sheet isOpen={isOpen} onClose={closeFilterModal} title={tCommon("filters")} footer={footer} bodyClassName="py-1">
        {body}
      </Sheet>
    );
  }

  return (
    <Dialog
      isOpen={isOpen}
      onClose={closeFilterModal}
      ariaLabel={tCommon("filters")}
      className="relative flex max-h-[88vh] w-full flex-col overflow-hidden rounded-3xl bg-white shadow-e4 sm:max-w-2xl"
    >
      <header className="relative flex shrink-0 items-center justify-center border-b border-primary/[0.08] px-6 py-4">
        <IconButton label={tCommon("close")} icon={<BrandCloseIcon size={18} />} onClick={closeFilterModal} size="sm" className="!absolute start-4" />
        <h2 id={titleId} className="font-serif text-heading text-primary-900">
          {tCommon("filters")}
        </h2>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-1">{body}</div>
      <div className="shrink-0 border-t border-primary/[0.08] bg-white px-6 py-4">{footer}</div>
    </Dialog>
  );
}
