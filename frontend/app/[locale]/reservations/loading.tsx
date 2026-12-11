import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/ui/Skeleton";
import AccountPageSkeleton from "@/components/profile/AccountPageSkeleton";

/** Host reservations placeholder: KPI tiles, search bar, then booking rows (ReservationsClient). */
export default async function ReservationsLoading() {
  const t = await getTranslations("ui");
  return (
    <AccountPageSkeleton width="wide" label={t("loading")}>
      <div className="space-y-10">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <Skeleton shape="pill" className="h-12 w-full lg:w-1/2" />
        <div className="space-y-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} aria-hidden="true" className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-e1 sm:p-5">
              <span className="skeleton block h-20 w-20 shrink-0 rounded-xl sm:h-24 sm:w-28" />
              <div className="flex-1 space-y-2.5">
                <Skeleton className="h-3 w-24 rounded-md" />
                <Skeleton className="h-5 w-1/2 rounded-md" />
                <Skeleton className="h-3.5 w-2/3 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </AccountPageSkeleton>
  );
}
