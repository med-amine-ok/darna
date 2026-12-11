import { notFound } from "next/navigation";
import { guardPage } from "@/lib/auth/page-guard";
import { getListingById } from "@/lib/data/listings";
import { pageMetadata } from "@/lib/metadata";
import StayReviewClient from "@/app/[locale]/(panel)/stays/[id]/review/StayReviewClient";

export const generateMetadata = pageMetadata("listingReview");

export default async function ExperienceReviewPage(
  props: {
    params: Promise<{ id: string; locale: string }>;
  }
) {
  const params = await props.params;
  const denied = await guardPage("listings.view");
  if (denied) return denied;

  const listing = await getListingById(params.id);
  if (!listing) notFound();

  return <StayReviewClient stay={listing} />;
}
