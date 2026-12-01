import { notFound } from "next/navigation";
import { OrgProfilePage, orgProfileMetadata, type OrgProfileParams } from "@/components/agency/orgProfilePage";
import { isVerticalEnabled } from "@/lib/verticals";

export const dynamic = "force-dynamic";

/** Public profile of a hotel (see lib/host-profile.ts for the route of each host category). */
export function generateMetadata(props: OrgProfileParams) {
  return orgProfileMetadata(props, "hotel");
}

export default function Page(props: OrgProfileParams) {
  // Hotels are switched off for now (lib/verticals.ts).
  if (!isVerticalEnabled("hotel")) notFound();
  return OrgProfilePage(props, "hotel");
}
