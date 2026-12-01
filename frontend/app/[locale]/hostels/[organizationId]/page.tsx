import { notFound } from "next/navigation";
import { OrgProfilePage, orgProfileMetadata, type OrgProfileParams } from "@/components/agency/orgProfilePage";
import { isVerticalEnabled } from "@/lib/verticals";

export const dynamic = "force-dynamic";

/** Public profile of a hostel (see lib/host-profile.ts for the route of each host category). */
export function generateMetadata(props: OrgProfileParams) {
  return orgProfileMetadata(props, "hostel");
}

export default function Page(props: OrgProfileParams) {
  // Hostels are switched off for now (lib/verticals.ts).
  if (!isVerticalEnabled("hostel")) notFound();
  return OrgProfilePage(props, "hostel");
}
