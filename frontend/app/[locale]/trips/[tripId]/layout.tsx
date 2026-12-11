import { notFound } from "next/navigation";
import ScopedIntlProvider from "@/components/i18n/ScopedIntlProvider";
import { loadPublicTrip } from "@/lib/server/public-detail";

/**
 * Existence check above the loading.tsx Suspense boundary: a missing (or draft) trip
 * calls notFound() before anything streams, so the response keeps its 404 status.
 */
export default async function TripLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { locale: string; tripId: string };
}) {
  // Same cached read as the page and its metadata: one API call per request.
  const trip = await loadPublicTrip(params.tripId);
  if (!trip) notFound();
  return <ScopedIntlProvider scope="tripDetail">{children}</ScopedIntlProvider>;
}
