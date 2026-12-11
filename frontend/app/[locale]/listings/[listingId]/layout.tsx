import { notFound } from "next/navigation";
import { loadPublicListing } from "@/lib/server/public-detail";

/**
 * Existence check above the loading.tsx Suspense boundary: a missing (or hidden) listing
 * calls notFound() before anything streams, so the response keeps its 404 status while
 * real listings still show the skeleton instantly.
 */
export default async function ListingLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { locale: string; listingId: string };
}) {
  // Same cached read as the page and its metadata: one API call per request.
  const listing = await loadPublicListing(params.listingId);
  if (!listing) notFound();
  return children;
}
