import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/server/session";
import { getHostListings } from "@/lib/data/listings";
import { getReviewsByUserId } from "@/lib/data/reviews";
import UserProfileClient from "@/components/profile/UserProfileClient";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const t = await getTranslations({ locale: params.locale, namespace: "profile" });
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

export default async function ProfilePage(
  props: {
    params: Promise<{ locale: string }>;
  }
) {
  const params = await props.params;
  const locale = params?.locale || "en";
  const currentUser = await getSessionUser();

  if (!currentUser) {
    redirect(`/${locale}/login?callbackUrl=/${locale}/profile`);
  }

  // The owner sees all of their own listings, drafts included.
  // An API failure shows empty lists, never a crashed page.
  const [userListings, reviews] = await Promise.all([
    getHostListings({ userId: currentUser.id }).catch(() => []),
    getReviewsByUserId(currentUser.id).catch(() => []),
  ]);

  return (
    <div className="min-h-[calc(100dvh-5rem)] bg-darnaBg pb-20 pt-6 sm:pt-10">
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
        <UserProfileClient
          user={currentUser}
          listings={userListings}
          reviews={reviews}
          isOwner={true}
        />
      </div>
    </div>
  );
}
