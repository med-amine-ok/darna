import { getTranslations } from "next-intl/server";
import { SkeletonListingCard } from "@/components/ui/Skeleton";
import AccountPageSkeleton from "@/components/profile/AccountPageSkeleton";

/** Favorites placeholder: account header, then the card grid of FavoritesClient. */
export default async function FavoritesLoading() {
  const t = await getTranslations("ui");
  return (
    <AccountPageSkeleton width="wide" label={t("loading")}>
      <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <SkeletonListingCard key={i} />
        ))}
      </div>
    </AccountPageSkeleton>
  );
}
