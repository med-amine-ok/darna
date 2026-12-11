import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/ui/Skeleton";
import AccountPageSkeleton from "@/components/profile/AccountPageSkeleton";

/** Trips placeholder: account header, then the two-column trip cards of TripsClient. */
export default async function TripsLoading() {
  const t = await getTranslations("ui");
  return (
    <AccountPageSkeleton label={t("loading")}>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} aria-hidden="true" className="overflow-hidden rounded-2xl bg-white shadow-e1">
            <span className="skeleton block aspect-[16/10] w-full" />
            <div className="space-y-2.5 p-5">
              <Skeleton className="h-5 w-3/5 rounded-md" />
              <Skeleton className="h-3.5 w-2/5 rounded-md" />
              <Skeleton className="h-3.5 w-1/3 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </AccountPageSkeleton>
  );
}
